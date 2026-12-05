import { tx } from './db.js';
import { HttpError } from './http.js';
import { PLANS, STATUS_IDS, CHANGELOG_TAGS, planFor, statusInfo } from './plans.js';
import {
  hashPassword,
  verifyPassword,
  randomToken,
  sha256,
  slugify,
  isEmail,
  clean,
} from './security.js';
import { escapeHtml } from './html.js';

const SESSION_TTL_MS = 30 * 24 * 3600 * 1000;
const RESET_TTL_MS = 60 * 60 * 1000;
const RESERVED_SLUGS = new Set(['app', 'api', 'admin', 'b', 'login', 'signup', 'logout', 'pricing', 'static', 'widget', 'www']);

const plain = (row) => (row ? { ...row } : row);
const all = (rows) => rows.map((r) => ({ ...r }));

/** Data access layer. All business rules (plan limits, merging, notifications) live here. */
export class Store {
  constructor(db, config) {
    this.db = db;
    this.config = config;
  }

  q(sql) {
    return this.db.prepare(sql);
  }

  // ---------------------------------------------------------------- users

  async createUser({ email, name, password }) {
    email = clean(email, 254).toLowerCase();
    name = clean(name, 80);
    if (!isEmail(email)) throw new HttpError(422, 'Enter a valid email address.');
    if (!name) throw new HttpError(422, 'Enter your name.');
    if (typeof password !== 'string' || password.length < 8) {
      throw new HttpError(422, 'Password must be at least 8 characters.');
    }
    if (this.findUserByEmail(email)) throw new HttpError(409, 'An account with that email already exists.');
    const hash = await hashPassword(password);
    const { lastInsertRowid } = this.q('INSERT INTO users (email, name, password_hash) VALUES (?, ?, ?)').run(email, name, hash);
    return this.getUser(Number(lastInsertRowid));
  }

  userCount() {
    return this.q('SELECT COUNT(*) AS n FROM users').get().n;
  }

  getUser(id) {
    return plain(this.q('SELECT id, email, name, created_at FROM users WHERE id = ?').get(id));
  }

  findUserByEmail(email) {
    return plain(this.q('SELECT id, email, name, created_at FROM users WHERE email = ?').get(String(email || '').trim()));
  }

  async authenticate(email, password) {
    const row = this.q('SELECT * FROM users WHERE email = ?').get(String(email || '').trim());
    if (!row) {
      await hashPassword('timing-equaliser');
      return null;
    }
    return (await verifyPassword(String(password || ''), row.password_hash)) ? this.getUser(row.id) : null;
  }

  createSession(userId) {
    const token = randomToken();
    const csrf = randomToken(18);
    this.q('DELETE FROM sessions WHERE expires_at < ?').run(Date.now());
    this.q('INSERT INTO sessions (token_hash, user_id, csrf, expires_at) VALUES (?, ?, ?, ?)').run(
      sha256(token),
      userId,
      csrf,
      Date.now() + SESSION_TTL_MS,
    );
    return { token, csrf };
  }

  getSession(token) {
    if (!token) return null;
    const row = this.q('SELECT * FROM sessions WHERE token_hash = ?').get(sha256(token));
    if (!row || row.expires_at < Date.now()) return null;
    const user = this.getUser(row.user_id);
    return user ? { user, csrf: row.csrf } : null;
  }

  deleteSession(token) {
    if (token) this.q('DELETE FROM sessions WHERE token_hash = ?').run(sha256(token));
  }

  createPasswordReset(email) {
    const user = this.findUserByEmail(email);
    if (!user) return null;
    const token = randomToken();
    this.q('INSERT INTO password_resets (token_hash, user_id, expires_at) VALUES (?, ?, ?)').run(sha256(token), user.id, Date.now() + RESET_TTL_MS);
    this.enqueueEmail(
      user.email,
      'Reset your Signalboard password',
      `<p>Hi ${escapeHtml(user.name)},</p><p>Reset your password with this link (valid for 1 hour):</p>` +
        `<p><a href="${this.config.baseUrl}/reset/${token}">${this.config.baseUrl}/reset/${token}</a></p>` +
        '<p>If you did not ask for this, you can ignore this email.</p>',
    );
    return token;
  }

  async consumePasswordReset(token, password) {
    const row = this.q('SELECT * FROM password_resets WHERE token_hash = ?').get(sha256(String(token)));
    if (!row || row.expires_at < Date.now()) throw new HttpError(400, 'This reset link is invalid or has expired.');
    if (typeof password !== 'string' || password.length < 8) throw new HttpError(422, 'Password must be at least 8 characters.');
    const hash = await hashPassword(password);
    tx(this.db, () => {
      this.q('UPDATE users SET password_hash = ? WHERE id = ?').run(hash, row.user_id);
      this.q('DELETE FROM password_resets WHERE user_id = ?').run(row.user_id);
      this.q('DELETE FROM sessions WHERE user_id = ?').run(row.user_id);
    });
    return this.getUser(row.user_id);
  }

  // ----------------------------------------------------------- workspaces

  createWorkspace({ name, slug, ownerId }) {
    name = clean(name, 80);
    slug = slugify(slug || name, 40);
    if (!name) throw new HttpError(422, 'Give your workspace a name.');
    if (slug.length < 3) throw new HttpError(422, 'The workspace URL must be at least 3 characters.');
    if (RESERVED_SLUGS.has(slug)) throw new HttpError(422, 'That workspace URL is reserved.');
    if (this.getWorkspaceBySlug(slug)) throw new HttpError(409, 'That workspace URL is taken.');
    return tx(this.db, () => {
      const { lastInsertRowid } = this.q('INSERT INTO workspaces (slug, name, identify_secret) VALUES (?, ?, ?)').run(slug, name, randomToken(24));
      const id = Number(lastInsertRowid);
      this.q("INSERT INTO memberships (workspace_id, user_id, role) VALUES (?, ?, 'owner')").run(id, ownerId);
      this.q("INSERT INTO boards (workspace_id, slug, name, description) VALUES (?, 'feature-requests', 'Feature requests', 'Tell us what you would like to see next.')").run(id);
      return this.getWorkspace(id);
    });
  }

  getWorkspace(id) {
    return plain(this.q('SELECT * FROM workspaces WHERE id = ?').get(id));
  }

  getWorkspaceBySlug(slug) {
    return plain(this.q('SELECT * FROM workspaces WHERE slug = ?').get(String(slug || '')));
  }

  findWorkspaceByStripe({ customerId, subscriptionId }) {
    return plain(
      this.q('SELECT * FROM workspaces WHERE (stripe_subscription_id IS NOT NULL AND stripe_subscription_id = ?) OR (stripe_customer_id IS NOT NULL AND stripe_customer_id = ?)').get(
        subscriptionId || '',
        customerId || '',
      ),
    );
  }

  listWorkspacesForUser(userId) {
    return all(
      this.q('SELECT w.*, m.role FROM workspaces w JOIN memberships m ON m.workspace_id = w.id WHERE m.user_id = ? ORDER BY w.name').all(userId),
    );
  }

  membership(workspaceId, userId) {
    return plain(this.q('SELECT * FROM memberships WHERE workspace_id = ? AND user_id = ?').get(workspaceId, userId));
  }

  listMembers(workspaceId) {
    return all(
      this.q("SELECT u.id, u.email, u.name, m.role FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.workspace_id = ? ORDER BY m.role = 'owner' DESC, u.name").all(workspaceId),
    );
  }

  addMember(workspace, email) {
    const user = this.findUserByEmail(email);
    if (!user) throw new HttpError(404, 'No Signalboard account uses that email. Ask them to sign up first.');
    if (this.membership(workspace.id, user.id)) throw new HttpError(409, 'That person is already a member.');
    const limit = planFor(workspace, this.config).admins;
    if (this.listMembers(workspace.id).length >= limit) {
      throw new HttpError(402, `Your plan allows ${limit} admin${limit === 1 ? '' : 's'}. Upgrade to add more.`);
    }
    this.q("INSERT INTO memberships (workspace_id, user_id, role) VALUES (?, ?, 'admin')").run(workspace.id, user.id);
    return user;
  }

  removeMember(workspace, userId) {
    const m = this.membership(workspace.id, userId);
    if (!m) throw new HttpError(404, 'Member not found.');
    if (m.role === 'owner') throw new HttpError(422, 'The workspace owner cannot be removed.');
    this.q('DELETE FROM memberships WHERE workspace_id = ? AND user_id = ?').run(workspace.id, userId);
  }

  updateWorkspace(workspace, { name, accentColor, isPublic }) {
    const nextName = name === undefined ? workspace.name : clean(name, 80);
    if (!nextName) throw new HttpError(422, 'Workspace name cannot be empty.');
    const color = accentColor && /^#[0-9a-fA-F]{6}$/.test(accentColor) ? accentColor : workspace.accent_color;
    let pub = isPublic === undefined ? workspace.is_public : isPublic ? 1 : 0;
    if (!pub && !planFor(workspace, this.config).privateBoard) {
      throw new HttpError(402, 'Private boards are available on Pro and Business.');
    }
    this.q('UPDATE workspaces SET name = ?, accent_color = ?, is_public = ? WHERE id = ?').run(nextName, color, pub, workspace.id);
    return this.getWorkspace(workspace.id);
  }

  rotateIdentifySecret(workspace) {
    this.q('UPDATE workspaces SET identify_secret = ? WHERE id = ?').run(randomToken(24), workspace.id);
    return this.getWorkspace(workspace.id);
  }

  setPlan(workspaceId, plan, { customerId, subscriptionId } = {}) {
    if (!PLANS[plan]) throw new Error(`Unknown plan ${plan}`);
    this.q(
      'UPDATE workspaces SET plan = ?, stripe_customer_id = COALESCE(?, stripe_customer_id), stripe_subscription_id = COALESCE(?, stripe_subscription_id) WHERE id = ?',
    ).run(plan, customerId ?? null, subscriptionId ?? null, workspaceId);
    if (plan === 'free') {
      // Downgrade keeps data; only the private flag must fall back to public.
      this.q('UPDATE workspaces SET is_public = 1 WHERE id = ?').run(workspaceId);
    }
    return this.getWorkspace(workspaceId);
  }

  deleteWorkspace(workspaceId) {
    this.q('DELETE FROM workspaces WHERE id = ?').run(workspaceId);
  }

  // --------------------------------------------------------------- boards

  listBoards(workspaceId) {
    return all(
      this.q(
        "SELECT b.*, (SELECT COUNT(*) FROM posts p WHERE p.board_id = b.id AND p.merged_into IS NULL) AS post_count FROM boards b WHERE b.workspace_id = ? ORDER BY b.position, b.id",
      ).all(workspaceId),
    );
  }

  getBoard(workspaceId, slug) {
    return plain(this.q('SELECT * FROM boards WHERE workspace_id = ? AND slug = ?').get(workspaceId, String(slug)));
  }

  getBoardById(workspaceId, id) {
    return plain(this.q('SELECT * FROM boards WHERE workspace_id = ? AND id = ?').get(workspaceId, Number(id)));
  }

  createBoard(workspace, { name, description }) {
    name = clean(name, 60);
    if (!name) throw new HttpError(422, 'Board name is required.');
    const limit = planFor(workspace, this.config).boards;
    const count = this.q('SELECT COUNT(*) AS n FROM boards WHERE workspace_id = ?').get(workspace.id).n;
    if (count >= limit) throw new HttpError(402, `Your plan includes ${limit} board. Upgrade to Pro for unlimited boards.`);
    let base = slugify(name) || 'board';
    let slug = base;
    for (let i = 2; this.getBoard(workspace.id, slug); i += 1) slug = `${base}-${i}`;
    const { lastInsertRowid } = this.q('INSERT INTO boards (workspace_id, slug, name, description, position) VALUES (?, ?, ?, ?, ?)').run(
      workspace.id,
      slug,
      name,
      clean(description, 280),
      count,
    );
    return this.getBoardById(workspace.id, Number(lastInsertRowid));
  }

  updateBoard(board, { name, description }) {
    const n = clean(name, 60) || board.name;
    this.q('UPDATE boards SET name = ?, description = ? WHERE id = ?').run(n, clean(description ?? board.description, 280), board.id);
    return this.getBoardById(board.workspace_id, board.id);
  }

  deleteBoard(board) {
    const count = this.q('SELECT COUNT(*) AS n FROM boards WHERE workspace_id = ?').get(board.workspace_id).n;
    if (count <= 1) throw new HttpError(422, 'A workspace needs at least one board.');
    this.q('DELETE FROM boards WHERE id = ?').run(board.id);
  }

  // --------------------------------------------------------------- voters

  getVoter(id) {
    return plain(this.q('SELECT * FROM voters WHERE id = ?').get(id));
  }

  findVisitor(workspaceId, token) {
    if (!token) return null;
    return plain(this.q('SELECT * FROM voters WHERE workspace_id = ? AND visitor_token = ?').get(workspaceId, token));
  }

  getOrCreateVisitor(workspaceId, token) {
    const existing = this.findVisitor(workspaceId, token);
    if (existing) return existing;
    const { lastInsertRowid } = this.q('INSERT INTO voters (workspace_id, visitor_token) VALUES (?, ?)').run(workspaceId, token);
    return this.getVoter(Number(lastInsertRowid));
  }

  /**
   * Attach an email/name to a voter. If another voter already owns the email, the anonymous voter's
   * votes are folded into it and the browser token moves across, so people never lose their votes.
   */
  identifyVoter(workspaceId, voter, { email, name, verified = false }) {
    email = clean(email, 254).toLowerCase();
    name = clean(name, 80);
    if (!isEmail(email)) throw new HttpError(422, 'Enter a valid email address.');
    return tx(this.db, () => {
      const owner = plain(this.q('SELECT * FROM voters WHERE workspace_id = ? AND email = ?').get(workspaceId, email));
      if (!owner) {
        this.q('UPDATE voters SET email = ?, name = COALESCE(NULLIF(?, \'\'), name), verified = MAX(verified, ?) WHERE id = ?').run(email, name, verified ? 1 : 0, voter.id);
        return this.getVoter(voter.id);
      }
      if (owner.id === voter.id) {
        this.q("UPDATE voters SET name = COALESCE(NULLIF(?, ''), name), verified = MAX(verified, ?) WHERE id = ?").run(name, verified ? 1 : 0, owner.id);
        return this.getVoter(owner.id);
      }
      this.mergeVoters(voter, owner);
      this.q("UPDATE voters SET name = COALESCE(NULLIF(?, ''), name), verified = MAX(verified, ?) WHERE id = ?").run(name, verified ? 1 : 0, owner.id);
      return this.getVoter(owner.id);
    });
  }

  mergeVoters(from, into) {
    const affected = this.q('SELECT post_id FROM votes WHERE voter_id = ?').all(from.id).map((r) => r.post_id);
    this.q('INSERT OR IGNORE INTO votes (post_id, voter_id, created_at) SELECT post_id, ?, created_at FROM votes WHERE voter_id = ?').run(into.id, from.id);
    this.q('UPDATE posts SET voter_id = ? WHERE voter_id = ?').run(into.id, from.id);
    this.q('UPDATE comments SET voter_id = ? WHERE voter_id = ?').run(into.id, from.id);
    const token = from.visitor_token;
    this.q('DELETE FROM voters WHERE id = ?').run(from.id);
    if (token && !into.visitor_token) this.q('UPDATE voters SET visitor_token = ? WHERE id = ?').run(token, into.id);
    for (const postId of affected) this.recountVotes(postId);
  }

  /** Find or create a voter by email (API and signed identify flows). */
  voterByEmail(workspaceId, email, name = '', verified = false) {
    email = clean(email, 254).toLowerCase();
    if (!isEmail(email)) throw new HttpError(422, 'A valid email is required.');
    const existing = plain(this.q('SELECT * FROM voters WHERE workspace_id = ? AND email = ?').get(workspaceId, email));
    if (existing) {
      if (name || verified) {
        this.q("UPDATE voters SET name = COALESCE(NULLIF(?, ''), name), verified = MAX(verified, ?) WHERE id = ?").run(clean(name, 80), verified ? 1 : 0, existing.id);
      }
      return this.getVoter(existing.id);
    }
    const { lastInsertRowid } = this.q('INSERT INTO voters (workspace_id, email, name, verified) VALUES (?, ?, ?, ?)').run(workspaceId, email, clean(name, 80), verified ? 1 : 0);
    return this.getVoter(Number(lastInsertRowid));
  }

  // ---------------------------------------------------------------- posts

  createPost(workspace, { board, voter, title, body }) {
    title = clean(title, 140);
    body = clean(body, 5000);
    if (title.length < 3) throw new HttpError(422, 'Give your idea a short title (at least 3 characters).');
    if (!board || board.workspace_id !== workspace.id) throw new HttpError(422, 'Choose a board.');
    return tx(this.db, () => {
      const { lastInsertRowid } = this.q('INSERT INTO posts (workspace_id, board_id, voter_id, title, body) VALUES (?, ?, ?, ?, ?)').run(
        workspace.id,
        board.id,
        voter ? voter.id : null,
        title,
        body,
      );
      const id = Number(lastInsertRowid);
      if (voter) this.addVote(id, voter.id);
      return this.getPost(workspace.id, id);
    });
  }

  getPost(workspaceId, id) {
    return plain(
      this.q(
        `SELECT p.*, b.slug AS board_slug, b.name AS board_name, v.name AS author_name, v.email AS author_email
         FROM posts p JOIN boards b ON b.id = p.board_id LEFT JOIN voters v ON v.id = p.voter_id
         WHERE p.workspace_id = ? AND p.id = ?`,
      ).get(workspaceId, Number(id)),
    );
  }

  /**
   * List posts with filtering, search, sorting and pagination.
   * sort: top | new | trending
   */
  listPosts({ workspaceId, boardId, status, statuses, sort = 'top', q, voterId, limit = 50, offset = 0, includeMerged = false }) {
    const where = ['p.workspace_id = ?'];
    const args = [workspaceId];
    if (!includeMerged) where.push('p.merged_into IS NULL');
    if (boardId) {
      where.push('p.board_id = ?');
      args.push(boardId);
    }
    if (status && STATUS_IDS.includes(status)) {
      where.push('p.status = ?');
      args.push(status);
    } else if (statuses?.length) {
      where.push(`p.status IN (${statuses.map(() => '?').join(',')})`);
      args.push(...statuses);
    }
    if (q) {
      where.push("(p.title LIKE ? ESCAPE '\\' OR p.body LIKE ? ESCAPE '\\')");
      const like = `%${String(q).replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
      args.push(like, like);
    }
    const order = {
      new: 'p.pinned DESC, p.created_at DESC, p.id DESC',
      top: 'p.pinned DESC, p.vote_count DESC, p.created_at DESC',
      trending:
        "p.pinned DESC, (p.vote_count + 1.0) / pow(((julianday('now') - julianday(p.created_at)) * 24.0) + 2.0, 1.5) DESC, p.id DESC",
    }[sort] || 'p.pinned DESC, p.vote_count DESC, p.created_at DESC';
    const votedExpr = voterId ? 'EXISTS (SELECT 1 FROM votes vv WHERE vv.post_id = p.id AND vv.voter_id = ?)' : '0';
    const sql = `SELECT p.*, b.slug AS board_slug, b.name AS board_name, ${votedExpr} AS voted
      FROM posts p JOIN boards b ON b.id = p.board_id
      WHERE ${where.join(' AND ')} ORDER BY ${order} LIMIT ? OFFSET ?`;
    const finalArgs = voterId ? [voterId, ...args] : args;
    const rows = all(this.q(sql).all(...finalArgs, Math.min(Number(limit) || 50, 200), Math.max(Number(offset) || 0, 0)));
    const total = this.q(`SELECT COUNT(*) AS n FROM posts p WHERE ${where.join(' AND ')}`).get(...args).n;
    return { posts: rows.map((r) => ({ ...r, voted: Boolean(r.voted) })), total };
  }

  /** Lightweight duplicate detection used while someone types a new idea. */
  similarPosts(workspaceId, text, limit = 5) {
    const STOP = new Set(['the', 'a', 'an', 'to', 'and', 'or', 'for', 'of', 'in', 'on', 'with', 'be', 'is', 'it', 'add', 'please', 'can', 'would', 'should', 'able', 'support']);
    const words = [...new Set(String(text || '').toLowerCase().match(/[a-z0-9]{3,}/g) || [])].filter((w) => !STOP.has(w)).slice(0, 8);
    if (!words.length) return [];
    const scoreExpr = words.map(() => "(CASE WHEN lower(p.title) LIKE ? THEN 2 ELSE 0 END + CASE WHEN lower(p.body) LIKE ? THEN 1 ELSE 0 END)").join(' + ');
    const args = words.flatMap((w) => [`%${w}%`, `%${w}%`]);
    return all(
      this.q(
        `SELECT * FROM (SELECT p.id, p.title, p.status, p.vote_count, (${scoreExpr}) AS score FROM posts p
         WHERE p.workspace_id = ? AND p.merged_into IS NULL) WHERE score >= 2 ORDER BY score DESC, vote_count DESC LIMIT ?`,
      ).all(...args, workspaceId, limit),
    );
  }

  hasVoted(postId, voterId) {
    if (!voterId) return false;
    return Boolean(this.q('SELECT 1 FROM votes WHERE post_id = ? AND voter_id = ?').get(postId, voterId));
  }

  addVote(postId, voterId) {
    const res = this.q('INSERT OR IGNORE INTO votes (post_id, voter_id) VALUES (?, ?)').run(postId, voterId);
    if (res.changes) this.recountVotes(postId);
    return res.changes > 0;
  }

  removeVote(postId, voterId) {
    const res = this.q('DELETE FROM votes WHERE post_id = ? AND voter_id = ?').run(postId, voterId);
    if (res.changes) this.recountVotes(postId);
    return res.changes > 0;
  }

  toggleVote(post, voter) {
    if (post.merged_into) throw new HttpError(422, 'This idea was merged into another one.');
    return tx(this.db, () => {
      const voted = this.hasVoted(post.id, voter.id);
      if (voted) this.removeVote(post.id, voter.id);
      else this.addVote(post.id, voter.id);
      const count = this.q('SELECT vote_count FROM posts WHERE id = ?').get(post.id).vote_count;
      return { voted: !voted, count };
    });
  }

  recountVotes(postId) {
    this.q('UPDATE posts SET vote_count = (SELECT COUNT(*) FROM votes WHERE post_id = ?) WHERE id = ?').run(postId, postId);
  }

  listVoters(postId) {
    return all(
      this.q('SELECT v.id, v.name, v.email, v.verified, vo.created_at FROM votes vo JOIN voters v ON v.id = vo.voter_id WHERE vo.post_id = ? ORDER BY vo.created_at DESC').all(postId),
    );
  }

  /** Change a post's status and email every voter who left an email (on plans with notifications). */
  updatePostStatus(workspace, post, status) {
    if (!STATUS_IDS.includes(status)) throw new HttpError(422, 'Unknown status.');
    if (post.status === status) return post;
    this.q("UPDATE posts SET status = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?").run(status, post.id);
    if (planFor(workspace, this.config).emailNotifications) {
      const recipients = this.q(
        'SELECT DISTINCT v.email, v.name FROM votes vo JOIN voters v ON v.id = vo.voter_id WHERE vo.post_id = ? AND v.email IS NOT NULL',
      ).all(post.id);
      const label = statusInfo(status).label;
      const url = `${this.config.baseUrl}/b/${workspace.slug}/p/${post.id}`;
      for (const r of recipients) {
        this.enqueueEmail(
          r.email,
          `${workspace.name}: "${post.title}" is now ${label}`,
          `<p>Hi${r.name ? ` ${escapeHtml(r.name)}` : ''},</p>` +
            `<p>An idea you voted for on <strong>${escapeHtml(workspace.name)}</strong> was updated:</p>` +
            `<p><a href="${url}">${escapeHtml(post.title)}</a> is now <strong>${escapeHtml(label)}</strong>.</p>` +
            '<p>Thanks for helping shape the product.</p>',
        );
      }
    }
    return this.getPost(workspace.id, post.id);
  }

  updatePost(post, { title, body, boardId }) {
    const t = title === undefined ? post.title : clean(title, 140);
    if (t.length < 3) throw new HttpError(422, 'Title must be at least 3 characters.');
    const b = body === undefined ? post.body : clean(body, 5000);
    let board = post.board_id;
    if (boardId !== undefined && boardId !== '') {
      const target = this.getBoardById(post.workspace_id, boardId);
      if (!target) throw new HttpError(422, 'Unknown board.');
      board = target.id;
    }
    this.q("UPDATE posts SET title = ?, body = ?, board_id = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?").run(t, b, board, post.id);
    return this.getPost(post.workspace_id, post.id);
  }

  setPinned(post, pinned) {
    this.q('UPDATE posts SET pinned = ? WHERE id = ?').run(pinned ? 1 : 0, post.id);
  }

  deletePost(post) {
    this.q('DELETE FROM posts WHERE id = ?').run(post.id);
  }

  /** Merge a duplicate into a target: votes are combined (no double counting) and the source is hidden. */
  mergePost(workspaceId, sourceId, targetId) {
    const source = this.getPost(workspaceId, sourceId);
    const target = this.getPost(workspaceId, targetId);
    if (!source || !target) throw new HttpError(404, 'Post not found.');
    if (source.id === target.id) throw new HttpError(422, 'A post cannot be merged into itself.');
    if (target.merged_into) throw new HttpError(422, 'Cannot merge into a post that was itself merged.');
    return tx(this.db, () => {
      this.q('INSERT OR IGNORE INTO votes (post_id, voter_id, created_at) SELECT ?, voter_id, created_at FROM votes WHERE post_id = ?').run(target.id, source.id);
      this.q('UPDATE posts SET merged_into = ? WHERE merged_into = ?').run(target.id, source.id);
      this.q("UPDATE posts SET merged_into = ?, status = 'closed' WHERE id = ?").run(target.id, source.id);
      this.q('INSERT INTO comments (post_id, body, is_official) VALUES (?, ?, 1)').run(
        target.id,
        `Merged in "${source.title}"${source.body ? `:\n\n${source.body.slice(0, 1000)}` : ''}`,
      );
      this.recountVotes(target.id);
      this.recountComments(target.id);
      return this.getPost(workspaceId, target.id);
    });
  }

  // ------------------------------------------------------------- comments

  addComment(post, { voter, user, body, official = false }) {
    body = clean(body, 3000);
    if (!body) throw new HttpError(422, 'Comment cannot be empty.');
    this.q('INSERT INTO comments (post_id, voter_id, user_id, body, is_official) VALUES (?, ?, ?, ?, ?)').run(
      post.id,
      voter ? voter.id : null,
      user ? user.id : null,
      body,
      official && user ? 1 : 0,
    );
    this.recountComments(post.id);
  }

  recountComments(postId) {
    this.q('UPDATE posts SET comment_count = (SELECT COUNT(*) FROM comments WHERE post_id = ?) WHERE id = ?').run(postId, postId);
  }

  listComments(postId) {
    return all(
      this.q(
        `SELECT c.*, COALESCE(u.name, v.name) AS author_name FROM comments c
         LEFT JOIN users u ON u.id = c.user_id LEFT JOIN voters v ON v.id = c.voter_id
         WHERE c.post_id = ? ORDER BY c.created_at, c.id`,
      ).all(postId),
    );
  }

  deleteComment(post, commentId) {
    this.q('DELETE FROM comments WHERE id = ? AND post_id = ?').run(Number(commentId), post.id);
    this.recountComments(post.id);
  }

  // ------------------------------------------------------------ changelog

  listChangelog(workspaceId, { publishedOnly = true, limit = 50 } = {}) {
    const where = publishedOnly ? 'AND published_at IS NOT NULL' : '';
    return all(
      this.q(
        `SELECT * FROM changelog_entries WHERE workspace_id = ? ${where}
         ORDER BY published_at IS NULL DESC, published_at DESC, created_at DESC LIMIT ?`,
      ).all(workspaceId, limit),
    );
  }

  getChangelog(workspaceId, id) {
    return plain(this.q('SELECT * FROM changelog_entries WHERE workspace_id = ? AND id = ?').get(workspaceId, Number(id)));
  }

  saveChangelog(workspaceId, { id, title, body, tag, publish }) {
    title = clean(title, 140);
    if (!title) throw new HttpError(422, 'Changelog entries need a title.');
    tag = CHANGELOG_TAGS.includes(tag) ? tag : 'new';
    body = clean(body, 20000);
    if (id) {
      const existing = this.getChangelog(workspaceId, id);
      if (!existing) throw new HttpError(404, 'Entry not found.');
      const publishedAt = publish === undefined ? existing.published_at : publish ? existing.published_at || new Date().toISOString() : null;
      this.q('UPDATE changelog_entries SET title = ?, body = ?, tag = ?, published_at = ? WHERE id = ?').run(title, body, tag, publishedAt, existing.id);
      return this.getChangelog(workspaceId, existing.id);
    }
    const { lastInsertRowid } = this.q('INSERT INTO changelog_entries (workspace_id, title, body, tag, published_at) VALUES (?, ?, ?, ?, ?)').run(
      workspaceId,
      title,
      body,
      tag,
      publish ? new Date().toISOString() : null,
    );
    return this.getChangelog(workspaceId, Number(lastInsertRowid));
  }

  deleteChangelog(workspaceId, id) {
    this.q('DELETE FROM changelog_entries WHERE workspace_id = ? AND id = ?').run(workspaceId, Number(id));
  }

  // ------------------------------------------------------------- API keys

  createApiKey(workspace, name) {
    if (!planFor(workspace, this.config).api) throw new HttpError(402, 'The REST API is available on the Business plan.');
    const key = `sb_${randomToken(24)}`;
    this.q('INSERT INTO api_keys (workspace_id, name, prefix, key_hash) VALUES (?, ?, ?, ?)').run(workspace.id, clean(name, 60) || 'API key', key.slice(0, 10), sha256(key));
    return key;
  }

  listApiKeys(workspaceId) {
    return all(this.q('SELECT id, name, prefix, last_used_at, created_at FROM api_keys WHERE workspace_id = ? ORDER BY id DESC').all(workspaceId));
  }

  revokeApiKey(workspaceId, id) {
    this.q('DELETE FROM api_keys WHERE workspace_id = ? AND id = ?').run(workspaceId, Number(id));
  }

  workspaceForApiKey(key) {
    if (!key || !key.startsWith('sb_')) return null;
    const row = this.q('SELECT * FROM api_keys WHERE key_hash = ?').get(sha256(key));
    if (!row) return null;
    this.q("UPDATE api_keys SET last_used_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?").run(row.id);
    return this.getWorkspace(row.workspace_id);
  }

  // ---------------------------------------------------------------- stats

  stats(workspaceId) {
    const one = (sql, ...a) => this.q(sql).get(workspaceId, ...a).n;
    const byStatus = Object.fromEntries(
      this.q('SELECT status, COUNT(*) AS n FROM posts WHERE workspace_id = ? AND merged_into IS NULL GROUP BY status').all(workspaceId).map((r) => [r.status, r.n]),
    );
    return {
      posts: one('SELECT COUNT(*) AS n FROM posts WHERE workspace_id = ? AND merged_into IS NULL'),
      votes: one('SELECT COUNT(*) AS n FROM votes vo JOIN posts p ON p.id = vo.post_id WHERE p.workspace_id = ?'),
      voters: one('SELECT COUNT(*) AS n FROM voters WHERE workspace_id = ? AND id IN (SELECT voter_id FROM votes UNION SELECT voter_id FROM comments WHERE voter_id IS NOT NULL UNION SELECT voter_id FROM posts WHERE voter_id IS NOT NULL)'),
      postsLast30: one("SELECT COUNT(*) AS n FROM posts WHERE workspace_id = ? AND created_at >= strftime('%Y-%m-%dT%H:%M:%fZ','now','-30 days')"),
      votesLast30: one("SELECT COUNT(*) AS n FROM votes vo JOIN posts p ON p.id = vo.post_id WHERE p.workspace_id = ? AND vo.created_at >= strftime('%Y-%m-%dT%H:%M:%fZ','now','-30 days')"),
      byStatus,
    };
  }

  exportCsv(workspaceId) {
    const rows = this.q(
      `SELECT p.id, b.name AS board, p.title, p.body, p.status, p.vote_count, p.comment_count, v.email AS author_email, p.created_at
       FROM posts p JOIN boards b ON b.id = p.board_id LEFT JOIN voters v ON v.id = p.voter_id
       WHERE p.workspace_id = ? AND p.merged_into IS NULL ORDER BY p.vote_count DESC`,
    ).all(workspaceId);
    const header = ['id', 'board', 'title', 'body', 'status', 'votes', 'comments', 'author_email', 'created_at'];
    const cell = (v) => {
      let s = String(v ?? '');
      if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // neutralise spreadsheet formula injection
      return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const lines = [header.join(',')];
    for (const r of rows) {
      lines.push([r.id, r.board, r.title, r.body, r.status, r.vote_count, r.comment_count, r.author_email, r.created_at].map(cell).join(','));
    }
    return `${lines.join('\r\n')}\r\n`;
  }

  // --------------------------------------------------------------- outbox

  enqueueEmail(to, subject, htmlBody) {
    this.q('INSERT INTO outbox (to_email, subject, html) VALUES (?, ?, ?)').run(to, subject, htmlBody);
  }

  pendingEmails(limit = 20) {
    return all(this.q('SELECT * FROM outbox WHERE sent_at IS NULL AND attempts < 5 ORDER BY id LIMIT ?').all(limit));
  }

  markEmailSent(id) {
    this.q("UPDATE outbox SET sent_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'), attempts = attempts + 1 WHERE id = ?").run(id);
  }

  markEmailFailed(id, error) {
    this.q('UPDATE outbox SET attempts = attempts + 1, last_error = ? WHERE id = ?').run(String(error).slice(0, 500), id);
  }
}

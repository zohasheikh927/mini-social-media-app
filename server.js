const express = require('express');
const crypto = require('crypto');
const path = require('path');
const db = require('./database');

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// ---------- Helpers ----------

// Passwords are never stored as plain text: we store "salt:hash".
function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function checkPassword(password, stored) {
  const salt = stored.split(':')[0];
  return hashPassword(password, salt) === stored;
}

function createSession(userId) {
  const token = crypto.randomBytes(32).toString('hex');
  db.prepare('INSERT INTO sessions (token, user_id) VALUES (?, ?)').run(token, userId);
  return token;
}

// Returns the text without extra spaces, or '' if it is not text.
function clean(value) {
  return typeof value === 'string' ? value.trim() : '';
}

// Only logged-in users can pass this check.
function requireLogin(req, res, next) {
  const token = (req.headers.authorization || '').replace('Bearer ', '');
  const session = db.prepare('SELECT user_id FROM sessions WHERE token = ?').get(token);
  if (!session) return res.status(401).json({ error: 'Please log in' });
  req.userId = session.user_id;
  req.token = token;
  next();
}

// ---------- Register, login, logout ----------

app.post('/api/register', (req, res) => {
  const username = clean(req.body?.username).toLowerCase();
  const password = req.body?.password;

  if (!/^[a-z0-9_]{3,20}$/.test(username)) {
    return res.status(400).json({ error: 'Username: 3-20 letters, numbers or _' });
  }
  if (typeof password !== 'string' || password.length < 6) {
    return res.status(400).json({ error: 'Password must be at least 6 characters' });
  }
  if (db.prepare('SELECT id FROM users WHERE username = ?').get(username)) {
    return res.status(400).json({ error: 'Username already taken' });
  }

  const result = db.prepare('INSERT INTO users (username, password) VALUES (?, ?)')
    .run(username, hashPassword(password));
  res.json({ token: createSession(result.lastInsertRowid) });
});

app.post('/api/login', (req, res) => {
  const username = clean(req.body?.username).toLowerCase();
  const password = req.body?.password;
  const user = db.prepare('SELECT * FROM users WHERE username = ?').get(username);

  if (!user || typeof password !== 'string' || !checkPassword(password, user.password)) {
    return res.status(401).json({ error: 'Wrong username or password' });
  }
  res.json({ token: createSession(user.id) });
});

app.post('/api/logout', requireLogin, (req, res) => {
  db.prepare('DELETE FROM sessions WHERE token = ?').run(req.token);
  res.json({ ok: true });
});

// ---------- Profiles and follow ----------

// Profile details with follower and following counts.
function getProfile(userId, viewerId) {
  return db.prepare(`
    SELECT id, username, bio,
      (SELECT COUNT(*) FROM followers WHERE following_id = users.id) AS followers,
      (SELECT COUNT(*) FROM followers WHERE follower_id = users.id) AS following,
      EXISTS (SELECT 1 FROM followers
              WHERE follower_id = ? AND following_id = users.id) AS isFollowing
    FROM users WHERE id = ?
  `).get(viewerId, userId);
}

app.get('/api/me', requireLogin, (req, res) => {
  res.json(getProfile(req.userId, req.userId));
});

app.put('/api/me', requireLogin, (req, res) => {
  const bio = clean(req.body?.bio).slice(0, 160);
  db.prepare('UPDATE users SET bio = ? WHERE id = ?').run(bio, req.userId);
  res.json({ ok: true });
});

app.get('/api/users', requireLogin, (req, res) => {
  const ids = db.prepare('SELECT id FROM users ORDER BY username').all();
  res.json(ids.map(u => getProfile(u.id, req.userId)));
});

app.get('/api/users/:id', requireLogin, (req, res) => {
  const profile = getProfile(req.params.id, req.userId);
  if (!profile) return res.status(404).json({ error: 'User not found' });
  res.json(profile);
});

// Follow if not following, otherwise unfollow.
app.post('/api/users/:id/follow', requireLogin, (req, res) => {
  const target = Number(req.params.id);
  if (target === req.userId) return res.status(400).json({ error: 'You cannot follow yourself' });
  if (!db.prepare('SELECT id FROM users WHERE id = ?').get(target)) {
    return res.status(404).json({ error: 'User not found' });
  }

  const removed = db.prepare('DELETE FROM followers WHERE follower_id = ? AND following_id = ?')
    .run(req.userId, target);
  if (removed.changes === 0) {
    db.prepare('INSERT INTO followers (follower_id, following_id) VALUES (?, ?)')
      .run(req.userId, target);
  }
  res.json({ ok: true });
});

// ---------- Posts, likes and comments ----------

// Use ?feed=following or ?user=ID to filter the posts.
app.get('/api/posts', requireLogin, (req, res) => {
  let where = '';
  const params = [req.userId];

  if (req.query.user) {
    where = 'WHERE posts.user_id = ?';
    params.push(Number(req.query.user));
  } else if (req.query.feed === 'following') {
    where = `WHERE posts.user_id = ?
             OR posts.user_id IN (SELECT following_id FROM followers WHERE follower_id = ?)`;
    params.push(req.userId, req.userId);
  }

  const posts = db.prepare(`
    SELECT posts.*, users.username,
      (SELECT COUNT(*) FROM likes WHERE post_id = posts.id) AS likes,
      EXISTS (SELECT 1 FROM likes WHERE post_id = posts.id AND user_id = ?) AS liked
    FROM posts JOIN users ON users.id = posts.user_id
    ${where}
    ORDER BY posts.id DESC
  `).all(...params);

  const getComments = db.prepare(`
    SELECT comments.*, users.username
    FROM comments JOIN users ON users.id = comments.user_id
    WHERE post_id = ? ORDER BY comments.id
  `);

  res.json(posts.map(post => ({ ...post, comments: getComments.all(post.id) })));
});

app.post('/api/posts', requireLogin, (req, res) => {
  const content = clean(req.body?.content);
  if (!content || content.length > 500) {
    return res.status(400).json({ error: 'Post must be 1-500 characters' });
  }
  db.prepare('INSERT INTO posts (user_id, content) VALUES (?, ?)').run(req.userId, content);
  res.json({ ok: true });
});

app.delete('/api/posts/:id', requireLogin, (req, res) => {
  const result = db.prepare('DELETE FROM posts WHERE id = ? AND user_id = ?')
    .run(Number(req.params.id), req.userId);
  if (result.changes === 0) return res.status(403).json({ error: 'You can only delete your own post' });
  res.json({ ok: true });
});

// Like if not liked, otherwise unlike.
app.post('/api/posts/:id/like', requireLogin, (req, res) => {
  const postId = Number(req.params.id);
  if (!db.prepare('SELECT id FROM posts WHERE id = ?').get(postId)) {
    return res.status(404).json({ error: 'Post not found' });
  }

  const removed = db.prepare('DELETE FROM likes WHERE post_id = ? AND user_id = ?')
    .run(postId, req.userId);
  if (removed.changes === 0) {
    db.prepare('INSERT INTO likes (post_id, user_id) VALUES (?, ?)').run(postId, req.userId);
  }
  res.json({ ok: true });
});

app.post('/api/posts/:id/comments', requireLogin, (req, res) => {
  const postId = Number(req.params.id);
  const content = clean(req.body?.content);
  if (!content || content.length > 300) {
    return res.status(400).json({ error: 'Comment must be 1-300 characters' });
  }
  if (!db.prepare('SELECT id FROM posts WHERE id = ?').get(postId)) {
    return res.status(404).json({ error: 'Post not found' });
  }
  db.prepare('INSERT INTO comments (post_id, user_id, content) VALUES (?, ?, ?)')
    .run(postId, req.userId, content);
  res.json({ ok: true });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Running at http://localhost:${PORT}`));

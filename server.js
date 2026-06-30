const express = require('express');
const path = require('path');
const fs = require('fs');
const sqlite3 = require('sqlite3').verbose();
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

const app = express();
const PORT = process.env.PORT || 3000;
const SECRET = process.env.JWT_SECRET || 'change-me-in-production';
const DB_DIR = path.join(__dirname, 'data');
const DB_PATH = path.join(DB_DIR, 'blog.db');

fs.mkdirSync(DB_DIR, { recursive: true });

const db = new sqlite3.Database(DB_PATH);

function run(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.run(sql, params, function (err) {
      if (err) {
        reject(err);
      } else {
        resolve({ id: this.lastID, changes: this.changes });
      }
    });
  });
}

function get(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.get(sql, params, (err, row) => {
      if (err) {
        reject(err);
      } else {
        resolve(row);
      }
    });
  });
}

function all(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.all(sql, params, (err, rows) => {
      if (err) {
        reject(err);
      } else {
        resolve(rows);
      }
    });
  });
}

async function initializeDatabase() {
  await run(`PRAGMA foreign_keys = ON;`);
  await run(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);

  await run(`
    CREATE TABLE IF NOT EXISTS posts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      title TEXT NOT NULL,
      content TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
    );
  `);

  await run(`
    CREATE TABLE IF NOT EXISTS comments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      post_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      content TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (post_id) REFERENCES posts (id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
    );
  `);
}

function generateToken(user) {
  return jwt.sign({ userId: user.id, username: user.username, email: user.email }, SECRET, {
    expiresIn: '7d',
  });
}

function authenticate(req, res, next) {
  const header = req.headers.authorization;
  const token = header && header.startsWith('Bearer ')
    ? header.slice(7)
    : req.headers['x-auth-token'];

  if (!token) {
    return res.status(401).json({ error: 'Authentication required.' });
  }

  try {
    req.user = jwt.verify(token, SECRET);
    next();
  } catch (error) {
    return res.status(401).json({ error: 'Invalid or expired token.' });
  }
}

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', message: 'Blog platform API is running.' });
});

app.post('/api/register', async (req, res) => {
  try {
    const { username, email, password } = req.body;

    if (!username || !email || !password) {
      return res.status(400).json({ error: 'Username, email, and password are required.' });
    }

    const existingUser = await get('SELECT id FROM users WHERE email = ? OR username = ?', [email, username]);
    if (existingUser) {
      return res.status(409).json({ error: 'A user with that email or username already exists.' });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const result = await run('INSERT INTO users (username, email, password_hash) VALUES (?, ?, ?)', [username, email, passwordHash]);
    const user = await get('SELECT id, username, email FROM users WHERE id = ?', [result.id]);
    const token = generateToken(user);

    return res.status(201).json({ message: 'User registered successfully.', token, user });
  } catch (error) {
    console.error('Registration error:', error);
    return res.status(500).json({ error: 'Unable to register user.' });
  }
});

app.post('/api/login', async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required.' });
    }

    const user = await get('SELECT * FROM users WHERE email = ?', [email]);
    if (!user) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    const passwordMatches = await bcrypt.compare(password, user.password_hash);
    if (!passwordMatches) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    const safeUser = { id: user.id, username: user.username, email: user.email };
    const token = generateToken(safeUser);

    return res.json({ message: 'Login successful.', token, user: safeUser });
  } catch (error) {
    console.error('Login error:', error);
    return res.status(500).json({ error: 'Unable to log in.' });
  }
});

app.get('/api/auth/me', authenticate, async (req, res) => {
  try {
    const user = await get('SELECT id, username, email FROM users WHERE id = ?', [req.user.userId]);
    if (!user) {
      return res.status(404).json({ error: 'User not found.' });
    }
    return res.json({ user });
  } catch (error) {
    console.error('Me error:', error);
    return res.status(500).json({ error: 'Unable to load user information.' });
  }
});

app.get('/api/posts', async (req, res) => {
  try {
    const posts = await all(`
      SELECT
        p.id,
        p.title,
        p.content,
        p.created_at,
        p.user_id,
        u.username AS author_name,
        (SELECT COUNT(*) FROM comments c WHERE c.post_id = p.id) AS comments_count
      FROM posts p
      JOIN users u ON u.id = p.user_id
      ORDER BY p.created_at DESC
    `);

    const postsWithComments = await Promise.all(
      posts.map(async (post) => {
        const comments = await all(`
          SELECT c.*, u.username AS author_name
          FROM comments c
          JOIN users u ON u.id = c.user_id
          WHERE c.post_id = ?
          ORDER BY c.created_at ASC
        `, [post.id]);

        return {
          ...post,
          comments,
        };
      })
    );

    return res.json(postsWithComments);
  } catch (error) {
    console.error('List posts error:', error);
    return res.status(500).json({ error: 'Unable to load posts.' });
  }
});

app.get('/api/posts/:id', async (req, res) => {
  try {
    const post = await get(`
      SELECT p.*, u.username AS author_name
      FROM posts p
      JOIN users u ON u.id = p.user_id
      WHERE p.id = ?
    `, [req.params.id]);

    if (!post) {
      return res.status(404).json({ error: 'Post not found.' });
    }

    const comments = await all(`
      SELECT c.*, u.username AS author_name
      FROM comments c
      JOIN users u ON u.id = c.user_id
      WHERE c.post_id = ?
      ORDER BY c.created_at ASC
    `, [req.params.id]);

    return res.json({ post, comments });
  } catch (error) {
    console.error('Get post error:', error);
    return res.status(500).json({ error: 'Unable to load post.' });
  }
});

app.post('/api/posts', authenticate, async (req, res) => {
  try {
    const { title, content } = req.body;

    if (!title || !content) {
      return res.status(400).json({ error: 'Title and content are required.' });
    }

    const result = await run('INSERT INTO posts (user_id, title, content) VALUES (?, ?, ?)', [req.user.userId, title.trim(), content.trim()]);
    const newPost = await get('SELECT * FROM posts WHERE id = ?', [result.id]);

    return res.status(201).json({ message: 'Post created successfully.', post: newPost });
  } catch (error) {
    console.error('Create post error:', error);
    return res.status(500).json({ error: 'Unable to create post.' });
  }
});

app.put('/api/posts/:id', authenticate, async (req, res) => {
  try {
    const { title, content } = req.body;

    const post = await get('SELECT * FROM posts WHERE id = ?', [req.params.id]);
    if (!post) {
      return res.status(404).json({ error: 'Post not found.' });
    }

    if (post.user_id !== req.user.userId) {
      return res.status(403).json({ error: 'You can only edit your own posts.' });
    }

    if (!title || !content) {
      return res.status(400).json({ error: 'Title and content are required.' });
    }

    await run('UPDATE posts SET title = ?, content = ? WHERE id = ?', [title.trim(), content.trim(), req.params.id]);
    const updatedPost = await get('SELECT * FROM posts WHERE id = ?', [req.params.id]);

    return res.json({ message: 'Post updated successfully.', post: updatedPost });
  } catch (error) {
    console.error('Update post error:', error);
    return res.status(500).json({ error: 'Unable to update post.' });
  }
});

app.delete('/api/posts/:id', authenticate, async (req, res) => {
  try {
    const post = await get('SELECT * FROM posts WHERE id = ?', [req.params.id]);
    if (!post) {
      return res.status(404).json({ error: 'Post not found.' });
    }

    if (post.user_id !== req.user.userId) {
      return res.status(403).json({ error: 'You can only delete your own posts.' });
    }

    await run('DELETE FROM posts WHERE id = ?', [req.params.id]);
    return res.json({ message: 'Post deleted successfully.' });
  } catch (error) {
    console.error('Delete post error:', error);
    return res.status(500).json({ error: 'Unable to delete post.' });
  }
});

app.post('/api/posts/:id/comments', authenticate, async (req, res) => {
  try {
    const { content } = req.body;
    if (!content || !content.trim()) {
      return res.status(400).json({ error: 'Comment content is required.' });
    }

    const post = await get('SELECT id FROM posts WHERE id = ?', [req.params.id]);
    if (!post) {
      return res.status(404).json({ error: 'Post not found.' });
    }

    const result = await run('INSERT INTO comments (post_id, user_id, content) VALUES (?, ?, ?)', [req.params.id, req.user.userId, content.trim()]);
    const comment = await get('SELECT c.*, u.username AS author_name FROM comments c JOIN users u ON u.id = c.user_id WHERE c.id = ?', [result.id]);

    return res.status(201).json({ message: 'Comment added successfully.', comment });
  } catch (error) {
    console.error('Create comment error:', error);
    return res.status(500).json({ error: 'Unable to add comment.' });
  }
});

app.delete('/api/comments/:id', authenticate, async (req, res) => {
  try {
    const comment = await get('SELECT * FROM comments WHERE id = ?', [req.params.id]);
    if (!comment) {
      return res.status(404).json({ error: 'Comment not found.' });
    }

    if (comment.user_id !== req.user.userId) {
      return res.status(403).json({ error: 'You can only delete your own comments.' });
    }

    await run('DELETE FROM comments WHERE id = ?', [req.params.id]);
    return res.json({ message: 'Comment deleted successfully.' });
  } catch (error) {
    console.error('Delete comment error:', error);
    return res.status(500).json({ error: 'Unable to delete comment.' });
  }
});

app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

initializeDatabase()
  .then(() => {
    app.listen(PORT, () => {
      console.log(`Blog platform server running at http://localhost:${PORT}`);
    });
  })
  .catch((error) => {
    console.error('Database initialization failed:', error);
    process.exit(1);
  });

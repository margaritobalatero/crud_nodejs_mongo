
require('dotenv').config();

const express = require('express');
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const session = require('express-session');
const MongoStore = require('connect-mongo');

const app = express();
const port = process.env.PORT || 3000;

// Check required environment variables
if (!process.env.MONGO_URI ||
    !process.env.SESSION_SECRET ||
    !process.env.ADMIN_SETUP_KEY) {
  throw new Error('Missing required environment variables in .env');
}

app.use(express.json());
app.use(express.static('public'));

// Session configuration

// Trust Vercel's HTTPS proxy
app.set('trust proxy', 1);

// Persistent MongoDB sessions
app.use(session({
  name: 'junjie.sid',
  secret: process.env.SESSION_SECRET,
  resave: false,
  saveUninitialized: false,

  store: MongoStore.create({
    mongoUrl: process.env.MONGO_URI,
    collectionName: 'sessions',
    ttl: 8 * 60 * 60
  }),

  cookie: {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: 8 * 60 * 60 * 1000
  }
}));


// ===============================
// MONGODB CONNECTION FOR VERCEL
// ===============================

let mongoConnectionPromise;

async function connectDB() {
  if (mongoose.connection.readyState === 1) {
    return;
  }

  if (!mongoConnectionPromise) {
    mongoConnectionPromise = mongoose.connect(process.env.MONGO_URI)
      .catch(err => {
        mongoConnectionPromise = null;
        throw err;
      });
  }

  await mongoConnectionPromise;
}

// Connect to MongoDB before processing any API request
app.use('/api', async (req, res, next) => {
  try {
    await connectDB();
    next();
  } catch (err) {
    console.error('MongoDB connection error:', err);
    res.status(500).json({
      error: 'Database connection failed',
      details: err.message
    });
  }
});



// ===============================
// MONGODB SCHEMAS
// ===============================

const itemSchema = new mongoose.Schema({
  name: { type: String, required: true },
  description: String,
  unit_price: Number,
  quantity: Number,
  unit: String,
  imageUrl: String
});

const Item = mongoose.model('Item', itemSchema);

const adminSchema = new mongoose.Schema({
  username: {
    type: String,
    required: true,
    unique: true,
    lowercase: true,
    trim: true
  },
  passwordHash: {
    type: String,
    required: true
  }
});

const Admin = mongoose.model('Admin', adminSchema);

// ===============================
// AUTHENTICATION MIDDLEWARE
// ===============================

function requireAdmin(req, res, next) {
  if (!req.session.adminId) {
    return res.status(401).json({
      error: 'Administrator login required'
    });
  }

  next();
}

// ===============================
// AUTH STATUS
// ===============================

app.get('/api/auth/status', async (req, res) => {
  try {
    const hasAdmin = await Admin.exists({});

    res.json({
      hasAdmin: !!hasAdmin,
      isAdmin: !!req.session.adminId,
      username: req.session.username || null
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ===============================
// REGISTER JUNJIE - ONE TIME ONLY
// ===============================

app.post('/api/auth/register', async (req, res) => {
  try {
    const { username, password, setupKey } = req.body;

    if (!username || !password || !setupKey) {
      return res.status(400).json({
        error: 'All registration fields are required'
      });
    }

    if (setupKey !== process.env.ADMIN_SETUP_KEY) {
      return res.status(403).json({
        error: 'Invalid registration key'
      });
    }

    if (password.length < 12) {
      return res.status(400).json({
        error: 'Password must contain at least 12 characters'
      });
    }

    if (!/^[a-zA-Z0-9_-]{3,30}$/.test(username)) {
      return res.status(400).json({
        error: 'Username must be 3-30 characters using letters, numbers, _ or -'
      });
    }

    if (await Admin.exists({})) {
      return res.status(403).json({
        error: 'Administrator is already registered'
      });
    }

    const passwordHash = await bcrypt.hash(password, 12);

    const admin = await Admin.create({
      username,
      passwordHash
    });

    // Automatically log in after successful registration
    await new Promise((resolve, reject) => {
      req.session.regenerate(err => {
        if (err) reject(err);
        else resolve();
      });
    });

    req.session.adminId = admin._id.toString();
    req.session.username = admin.username;

    await new Promise((resolve, reject) => {
      req.session.save(err => {
        if (err) reject(err);
        else resolve();
      });
    });

    res.status(201).json({
      message: 'Administrator registered successfully',
      username: admin.username
    });

  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ===============================
// ADMIN LOGIN
// ===============================

app.post('/api/auth/login', async (req, res) => {
  try {
    const { username, password } = req.body;

    if (!username || !password) {
      return res.status(400).json({
        error: 'Enter username and password'
      });
    }

    const admin = await Admin.findOne({
      username: username.toLowerCase().trim()
    });

    if (!admin || !(await bcrypt.compare(password, admin.passwordHash))) {
      return res.status(401).json({
        error: 'Invalid username or password'
      });
    }

    await new Promise((resolve, reject) => {
      req.session.regenerate(err => {
        if (err) reject(err);
        else resolve();
      });
    });

    req.session.adminId = admin._id.toString();
    req.session.username = admin.username;

    await new Promise((resolve, reject) => {
      req.session.save(err => {
        if (err) reject(err);
        else resolve();
      });
    });

    res.json({
      message: 'Login successful',
      username: admin.username
    });

  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ===============================
// LOGOUT
// ===============================

app.post('/api/auth/logout', (req, res) => {
  req.session.destroy(err => {
    if (err) {
      return res.status(500).json({
        error: 'Unable to logout'
      });
    }

    res.clearCookie('junjie.sid', { path: '/' });
    res.json({ message: 'Logged out successfully' });
  });
});

// ===============================
// INVENTORY - PUBLIC VIEW
// ===============================

app.get('/api/items', async (req, res) => {
  try {
    const items = await Item.find().sort({ _id: -1 });
    res.json(items);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Read one - public
app.get('/api/items/:id', async (req, res) => {
  try {
    const item = await Item.findById(req.params.id);

    if (!item) {
      return res.status(404).send('Item not found');
    }

    res.json(item);
  } catch {
    res.status(400).send('Invalid ID');
  }
});

// ===============================
// CREATE - ADMIN ONLY
// ===============================

app.post('/api/items', requireAdmin, async (req, res) => {
  try {
    const {
      name,
      description,
      unit_price,
      quantity,
      unit,
      imageUrl
    } = req.body;

    const item = new Item({
      name,
      description,
      unit_price,
      quantity,
      unit,
      imageUrl
    });

    await item.save();

    res.status(201).json(item);

  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// ===============================
// UPDATE - ADMIN ONLY
// ===============================

app.put('/api/items/:id', requireAdmin, async (req, res) => {
  try {
    const {
      name,
      description,
      unit_price,
      quantity,
      unit,
      imageUrl
    } = req.body;

    const item = await Item.findByIdAndUpdate(
      req.params.id,
      {
        name,
        description,
        unit_price,
        quantity,
        unit,
        imageUrl
      },
      {
        new: true,
        runValidators: true
      }
    );

    if (!item) {
      return res.status(404).send('Item not found');
    }

    res.json(item);

  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// ===============================
// DELETE - ADMIN ONLY
// ===============================

app.delete('/api/items/:id', requireAdmin, async (req, res) => {
  try {
    const item = await Item.findByIdAndDelete(req.params.id);

    if (!item) {
      return res.status(404).send('Item not found');
    }

    res.status(204).send();

  } catch {
    res.status(400).send('Invalid ID');
  }
});

// ===============================
// START SERVER
// ===============================

async function startServer() {
  try {
    await mongoose.connect(process.env.MONGO_URI);

    console.log('MongoDB connected successfully');
    console.log('Database:', mongoose.connection.name);
    console.log('Total items:', await Item.countDocuments());

    app.listen(port, () => {
      console.log(`Server running at http://localhost:${port}`);
    });

  } catch (err) {
    console.error('Startup error:', err);
    process.exit(1);
  }
}

module.exports = app;

if (!process.env.VERCEL) {
  connectDB()
    .then(() => {
      console.log('MongoDB connected successfully');
      app.listen(port, () => {
        console.log(`Server running at http://localhost:${port}`);
      });
    })
    .catch(err => {
      console.error('Startup error:', err);
      process.exit(1);
    });
}

startServer();

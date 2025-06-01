const express = require('express');
const mongoose = require('mongoose');
const app = express();
const port = 3000;

app.use(express.json());
app.use(express.static('public'));


// Replace with your MongoDB Atlas connection string
const mongoUri = 'mongodb+srv://junjie:junjie55@junjiecluster.1cawbvg.mongodb.net/?retryWrites=true&w=majority&appName=AtlasApp/chatApp';

mongoose.connect(mongoUri, { useNewUrlParser: true, useUnifiedTopology: true })
  .then(() => console.log('MongoDB connected'))
  .catch(err => console.error('MongoDB connection error:', err));

const itemSchema = new mongoose.Schema({
  name: { type: String, required: true },
  description: String,
  unit_price: Number,
  quantity: Number,
  unit: String,
  imageUrl: String
});

const Item = mongoose.model('Item', itemSchema);

// Create
app.post('/api/items', async (req, res) => {
  try {
    const { name, description, unit_price, quantity, unit, imageUrl } = req.body;
    const item = new Item({ name, description, unit_price, quantity, unit, imageUrl });
    await item.save();
    res.status(201).json(item);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Read all
app.get('/api/items', async (req, res) => {
  try {
    const items = await Item.find();
    res.json(items);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Read one
app.get('/api/items/:id', async (req, res) => {
  try {
    const item = await Item.findById(req.params.id);
    if (!item) return res.status(404).send('Item not found');
    res.json(item);
  } catch {
    res.status(400).send('Invalid ID');
  }
});

// Update
app.put('/api/items/:id', async (req, res) => {
  try {
    const { name, description, unit_price, quantity, unit, imageUrl } = req.body;
    const item = await Item.findByIdAndUpdate(
      req.params.id,
      { name, description, unit_price, quantity, unit, imageUrl },
      { new: true, runValidators: true }
    );
    if (!item) return res.status(404).send('Item not found');
    res.json(item);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Delete
app.delete('/api/items/:id', async (req, res) => {
  try {
    const item = await Item.findByIdAndDelete(req.params.id);
    if (!item) return res.status(404).send('Item not found');
    res.status(204).send();
  } catch {
    res.status(400).send('Invalid ID');
  }
});

app.listen(port, () => {
  console.log(`Server running at http://localhost:${port}`);
});
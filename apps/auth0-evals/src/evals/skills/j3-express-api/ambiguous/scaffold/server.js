const path = require('node:path');
const express = require('express');

const app = express();
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.use(express.json());

app.get('/', (req, res) => {
  res.render('index', { title: 'Barkbook' });
});

app.get('/dogs', (req, res) => {
  res.render('dogs', { dogs: ['Rex', 'Fido'] });
});

app.get('/api/dogs', (req, res) => {
  res.json({ dogs: ['Rex', 'Fido'] });
});

app.post('/api/dogs', (req, res) => {
  res.status(201).json({ dog: req.body.name });
});

const port = process.env.PORT || 3000;
app.listen(port, () => console.log(`Listening on http://localhost:${port}`));

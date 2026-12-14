require('dotenv').config();
const express = require('express');
const { requireAuth, requireRole } = require('./middleware/auth');

const app = express();
app.use(express.json());

app.use('/api/citizen', require('./routes/citizen'));
app.use('/api', require('./routes/auth'));
app.use('/api/admin', requireAuth, requireRole('Admin'), require('./routes/admin'));
app.use('/api/me', requireAuth, require('./routes/me'));
app.use('/api/account', requireAuth, require('./routes/account'));
app.use('/api/admin', requireAuth, requireRole('Admin'), require('./routes/admin_accounts'));
app.use('/api/localbody', requireAuth, requireRole('Local Body'), require('./routes/localbody'));
app.listen(3000, () => console.log('Server running on port 3000')); 
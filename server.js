require('dotenv').config();
const express = require('express');
const { requireAuth, requireRole } = require('./middleware/auth');

const app = express();
// Before express.json(), so that reports with photos are not cut off at 100 KB
const violations = require('./routes/violations');
app.use('/api/violations', violations.open);
app.use(express.json());

// Registration switch and wrong-password limit (set by the admin)
const settings = require('./routes/admin_settings');
app.use(['/api/citizen/register', '/api/institution/register'], settings.registrationGate);
app.use('/api/login', settings.loginGuard);

app.use('/api/citizen', require('./routes/citizen'));
app.use('/api/institution', require('./routes/institution'));
app.use('/api', require('./routes/auth'));
app.use('/api/password', require('./routes/password_reset'));
app.use('/api/admin', requireAuth, requireRole('Admin'), require('./routes/admin'));
app.use('/api/admin', requireAuth, requireRole('Admin'), settings.router);
app.use('/api/me', requireAuth, require('./routes/me'));
app.use('/api/account', requireAuth, require('./routes/account'));
app.use('/api/admin', requireAuth, requireRole('Admin'), require('./routes/admin_accounts'));
app.use('/api/localbody', requireAuth, requireRole('Local Body'), require('./routes/localbody'));
const issues = require('./routes/issues');
app.use('/api/collector/issues', requireAuth, requireRole('Collector'), issues.collector);
app.use('/api/localbody/issues', requireAuth, requireRole('Local Body'), issues.localbody);
app.use('/api/localbody/violations', requireAuth, requireRole('Local Body'), violations.localbody);
const wards = require('./routes/wards');
app.use('/api/collector', requireAuth, requireRole('Collector'), wards.collector);
app.use('/api/localbody/wards', requireAuth, requireRole('Local Body'), wards.localbody);
app.listen(3000, () => console.log('Server running on port 3000'));
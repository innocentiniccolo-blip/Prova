'use strict';
const express = require('express');
module.exports = function dashboard(db) {
  const r = express.Router();
  r.get('/', (req, res) => res.render('dashboard', { titolo: 'Cruscotto' }));
  return r;
};

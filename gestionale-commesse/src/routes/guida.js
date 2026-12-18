'use strict';
const express = require('express');
module.exports = function rotte() {
  const r = express.Router();
  r.get('/guida', (req, res) => res.render('guida', { titolo: 'Guida' }));
  return r;
};

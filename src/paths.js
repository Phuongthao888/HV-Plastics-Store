'use strict';
const path = require('node:path');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const DB_PATH = path.join(DATA_DIR, 'store.db');

module.exports = { DATA_DIR, DB_PATH };

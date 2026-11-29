'use strict';
// Public demo: a fixed made-up paper and five made-up centres. It unlocks after 20 seconds.
const fs = require('fs');
const path = require('path');

const PAPER = fs.readFileSync(path.join(__dirname, 'demo-paper.txt'), 'utf8');

module.exports = {
  request: () => ({
    title: 'Live demo paper (fictional)',
    examName: 'Demo',
    unlockAt: new Date(Date.now() + 20000).toISOString(),
    centres: ['PUNE-01', 'MUM-02', 'NAG-03', 'DEL-04', 'BLR-05'],
    answers: ['B', 'C', 'C', 'B', 'D', 'B', 'C', 'D'],
    paperText: PAPER,
  }),
};

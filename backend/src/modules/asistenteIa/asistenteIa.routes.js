const express = require('express');
const controller = require('./asistenteIa.controller');

const router = express.Router();

// Módulo sandbox completamente aislado: sin dependencia de BD, roles ni rutas del club
router.get('/health', controller.health);
router.post('/chat', controller.chat);

module.exports = router;

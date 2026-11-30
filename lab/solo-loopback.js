'use strict';
// Exclusivo del laboratorio nativo: evita publicar los procesos en la LAN.
const net = require('node:net');
const listen = net.Server.prototype.listen;
net.Server.prototype.listen = function (...args) {
  if (typeof args[0] !== 'number') throw Error('El laboratorio solo admite puertos TCP');
  if (typeof args[1] !== 'string') args.splice(1, 0, '127.0.0.1');
  if (args[1] !== '127.0.0.1') throw Error('El laboratorio solo admite 127.0.0.1');
  return listen.apply(this, args);
};

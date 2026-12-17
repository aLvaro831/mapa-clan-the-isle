// Local demo: starts the server with sample passwords. Never use this in production.
process.env.MEMBER_KEY ||= 'miembro';
process.env.LEADER_KEY ||= 'lider';
require('./server.js');

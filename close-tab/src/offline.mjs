// Tripwire for accidental network use in this Node process and its Knolo children.
// These are application checks, not a system firewall or a sandbox for hostile code.
import net from 'node:net';
import tls from 'node:tls';
import dns from 'node:dns';
import dgram from 'node:dgram';
import { syncBuiltinESMExports } from 'node:module';

function offline() { throw Error('Offline replay denied a network operation'); }
globalThis.fetch = offline;
net.connect = net.createConnection = net.Socket.prototype.connect = tls.connect = offline;
dgram.createSocket = net.Server.prototype.listen = offline;
for (const key of Object.keys(dns)) {
  if (/^(lookup|resolve|reverse)/.test(key)) dns[key] = dns.promises[key] = offline;
}
syncBuiltinESMExports();

// Adds a fixed round-trip delay in front of PostgreSQL, to show the site with a distant database. Usage: node delay-proxy.mjs LISTEN_PORT TARGET_PORT ROUND_TRIP_MS
import net from "node:net";
const [listen, target, roundTrip] = process.argv.slice(2).map(Number);
const relay = (from, to) => {
  from.on("data", chunk => setTimeout(() => { if (!to.destroyed) to.write(chunk); }, roundTrip / 2));
  from.on("close", () => setTimeout(() => to.destroy(), roundTrip / 2));
  from.on("error", () => to.destroy());
};
net.createServer(client => {
  const server = net.connect(target, "127.0.0.1");
  client.setNoDelay(true); server.setNoDelay(true);
  relay(client, server); relay(server, client);
}).listen(listen, "127.0.0.1");

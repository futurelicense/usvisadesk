import dns from "node:dns";
import net from "node:net";

// Node races connection attempts and gives each address only 250ms. Over slow links (and to
// hosted databases such as Neon) every attempt can time out, especially without IPv6. Prefer
// IPv4 and let each client's own timeout decide instead. Imported by the database and HTTP
// modules so it applies before either opens a connection.
dns.setDefaultResultOrder("ipv4first");
net.setDefaultAutoSelectFamily(false);

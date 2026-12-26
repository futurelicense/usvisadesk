import { hashPassword, MIN_PASSWORD_LENGTH } from "../src/server/auth";
import { sql } from "../src/server/db";

// Creates a platform admin, or with --promote makes an existing account one.
// Promoting always sets a new password and signs out every session, so an
// account someone else registered under that address cannot keep access.
async function main() {
  const args = process.argv.slice(2);
  const promote = args.includes("--promote");
  const email = args.find((a) => !a.startsWith("--"))?.trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD ?? "";
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < MIN_PASSWORD_LENGTH) {
    throw new Error(
      `Usage: ADMIN_PASSWORD=<password of at least ${MIN_PASSWORD_LENGTH} characters> npm run admin:create -- admin@example.com [--promote]`,
    );
  }
  const passwordHash = await hashPassword(password);
  if (promote) {
    const [user] = await sql<{ id: string }[]>`
      update users set is_platform_admin = true, password_hash = ${passwordHash}
       where email = ${email} returning id`;
    if (!user) throw new Error("No account uses that email. Run the command without --promote to create it.");
    await sql`delete from sessions where user_id = ${user.id}`;
    console.log("Account promoted to admin. Its password was replaced and all its sessions were signed out.");
    return;
  }
  const [user] = await sql`
    insert into users (email, name, password_hash, is_platform_admin)
    values (${email}, ${email}, ${passwordHash}, true)
    on conflict (email) do nothing returning id`;
  if (!user) throw new Error("That account already exists. To make it an admin, run the same command with --promote.");
  console.log("Admin account created. Sign in with the supplied email and password.");
}
main().catch((error) => { console.error(error.message); process.exitCode = 1; }).finally(() => sql.end());

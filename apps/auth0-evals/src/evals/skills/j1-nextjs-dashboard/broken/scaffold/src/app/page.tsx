export default function Home() {
  return (
    <main>
      <h1>Barkbook</h1>
      <nav>
        <a href="/api/auth/login">Log in</a> | <a href="/api/auth/logout">Log out</a> | <a href="/dogs">Dogs</a> |{' '}
        <a href="/dashboard">Dashboard</a>
      </nav>
    </main>
  );
}

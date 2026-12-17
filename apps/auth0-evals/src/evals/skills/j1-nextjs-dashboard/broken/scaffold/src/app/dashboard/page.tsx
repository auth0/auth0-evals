import { withPageAuthRequired, getSession } from '@auth0/nextjs-auth0';

export default withPageAuthRequired(
  async function Dashboard() {
    const session = await getSession();
    return (
      <main>
        <h1>Dashboard</h1>
        <p>Welcome, {session?.user.name}</p>
      </main>
    );
  },
  { returnTo: '/dashboard' },
);

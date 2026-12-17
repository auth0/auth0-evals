import React from 'react';
import { useAuth0 } from '@auth0/auth0-react';
import Profile from './Profile';

export default function App() {
  const { loginWithRedirect, logout, isAuthenticated, isLoading, user, error } = useAuth0();

  if (isLoading) return <div>Loading...</div>;
  if (error) return <div>Login error: {error.message}</div>;

  if (!isAuthenticated) {
    return (
      <div>
        <h1>Barkbook</h1>
        <button onClick={() => loginWithRedirect()}>Log In</button>
      </div>
    );
  }

  return (
    <div>
      <h1>Welcome, {user?.name}</h1>
      <Profile />
      <button onClick={() => logout({ logoutParams: { returnTo: window.location.origin } })}>Log Out</button>
    </div>
  );
}

import React from 'react';
import { useAuth0 } from '@auth0/auth0-react';

export default function Profile() {
  const { user } = useAuth0();
  return (
    <section>
      <h2>Profile</h2>
      <p>{user?.email}</p>
    </section>
  );
}

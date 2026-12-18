import React, { useEffect, useState } from 'react';
import { useAuth0 } from '@auth0/auth0-react';

export default function Dogs() {
  const { getAccessTokenSilently } = useAuth0();
  const [dogs, setDogs] = useState([]);
  const [error, setError] = useState(null);

  useEffect(() => {
    (async () => {
      try {
        const token = await getAccessTokenSilently();
        const res = await fetch('https://api.barkbook.com/dogs', {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok) throw new Error(`API returned ${res.status}`);
        setDogs(await res.json());
      } catch (e) {
        setError(e.message);
      }
    })();
  }, [getAccessTokenSilently]);

  if (error) return <p>Could not load dogs: {error}</p>;
  return (
    <ul>
      {dogs.map((d) => (
        <li key={d.id}>{d.name}</li>
      ))}
    </ul>
  );
}

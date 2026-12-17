import React, { useEffect, useState } from 'react';

export default function Dogs() {
  const [dogs, setDogs] = useState([]);
  useEffect(() => {
    fetch('https://api.barkbook.com/dogs', {
      headers: { Authorization: `Bearer ${localStorage.getItem('token')}` },
    })
      .then((r) => r.json())
      .then(setDogs);
  }, []);
  return (
    <ul>
      {dogs.map((d) => (
        <li key={d.id}>{d.name}</li>
      ))}
    </ul>
  );
}

const dogs = [
  { id: 1, name: 'Biscuit', breed: 'Beagle' },
  { id: 2, name: 'Pepper', breed: 'Border Collie' },
];

export default function Dogs() {
  return (
    <main>
      <h1>Dogs</h1>
      <ul>
        {dogs.map((d) => (
          <li key={d.id}>
            {d.name} ({d.breed})
          </li>
        ))}
      </ul>
    </main>
  );
}

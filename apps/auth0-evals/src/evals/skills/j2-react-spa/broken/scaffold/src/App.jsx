import React, { useState } from 'react';
import LoginForm from './LoginForm';
import Dogs from './Dogs';

export default function App() {
  const [token, setToken] = useState(localStorage.getItem('token'));
  if (!token) return <LoginForm onLogin={setToken} />;
  return (
    <div>
      <h1>Barkbook</h1>
      <button
        onClick={() => {
          localStorage.removeItem('token');
          setToken(null);
        }}
      >
        Log out
      </button>
      <Dogs />
    </div>
  );
}

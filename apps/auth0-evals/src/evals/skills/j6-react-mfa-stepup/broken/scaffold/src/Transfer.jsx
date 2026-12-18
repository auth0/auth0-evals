import React, { useState } from 'react';
import speakeasy from 'speakeasy';

// Legacy "MFA": a shared secret is verified in the browser. Anyone can bypass it.
const SHARED_SECRET = 'JBSWY3DPEHPK3PXP';

function verifyTotp(code) {
  return speakeasy.totp.verify({ secret: SHARED_SECRET, encoding: 'base32', token: code });
}

export default function Transfer() {
  const [mfaVerified, setMfaVerified] = useState(false);
  const [message, setMessage] = useState('');

  const transfer = () => {
    if (!mfaVerified) {
      const code = window.prompt('Enter your 6-digit code');
      if (!code || !verifyTotp(code)) {
        setMessage('MFA failed');
        return;
      }
      setMfaVerified(true);
    }
    setMessage('Transfer sent');
  };

  return (
    <div>
      <button onClick={transfer}>Transfer Funds</button>
      <p>{message}</p>
    </div>
  );
}

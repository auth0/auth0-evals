import { UserProvider } from '@auth0/nextjs-auth0/client';

export const metadata = {
  title: 'Barkbook',
  description: 'A social network for dogs',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <UserProvider>{children}</UserProvider>
      </body>
    </html>
  );
}

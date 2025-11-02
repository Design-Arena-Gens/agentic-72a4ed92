import './globals.css';
import '../styles/globals.css';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Early Risk Signals - Educator Dashboard',
  description: 'Fuse spreadsheets, color-code risk, and notify mentors.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <div className="container">
          <header className="header">
            <div className="brand">
              <div className="logo" />
              <h1>Early Risk Signals</h1>
            </div>
            <nav>
              <a href="/">Dashboard</a>
            </nav>
          </header>
          {children}
          <div className="footer">Made for educators. Transparent and configurable.</div>
        </div>
      </body>
    </html>
  );
}

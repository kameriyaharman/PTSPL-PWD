import './globals.css';

export const metadata = { title: 'PTSPL · PWD Accessibility ERP', description: 'PTSPL PWD Accessibility ERP — admin control panel' };

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}

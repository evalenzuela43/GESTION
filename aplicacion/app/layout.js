import './globals.css'
import { IBM_Plex_Sans } from 'next/font/google'
const font = IBM_Plex_Sans({ subsets: ['latin'], weight: ['400', '500', '600'] })
export const metadata = { title: 'Inventario clínico' }
export default function RootLayout({ children }) {
  return <html lang="es"><body className={font.className}>{children}</body></html>
}

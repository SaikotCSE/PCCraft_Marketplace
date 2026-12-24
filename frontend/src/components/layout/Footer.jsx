// Footer — site footer with link groups + social + legal copy.
import { Link } from 'react-router-dom';
import { Mail, Phone, MapPin } from 'lucide-react';

import { useAuthStore } from '@context/useAuthStore';
import { paths } from '@routes/routePaths';
import { PCCRAFT_LOGO_TEXT } from '@assets/logos';

const ACCOUNT_LINKS = {
  visitor: [
    { label: 'Login', to: paths.login() },
    { label: 'Register', to: paths.register() },
    { label: 'Become a Vendor', to: paths.registerVendor() },
  ],
  customer: [
    { label: 'Profile', to: paths.profile() },
    { label: 'My Orders', to: paths.orders() },
    { label: 'My Returns', to: paths.returns() },
    { label: 'My PC Builds', to: paths.myBuilds() },
  ],
  vendor: [
    { label: 'Dashboard', to: paths.vendorDashboard() },
    { label: 'Account Settings', to: paths.vendorProfile() },
  ],
  admin: [
    { label: 'Dashboard', to: paths.adminDashboard() },
    { label: 'Profile', to: paths.profile() },
  ],
};

const groupsFor = (role) => [
  {
    title: 'Shop',
    links: [
      { label: 'All Products', to: paths.products() },
      { label: 'Categories', to: paths.categories() },
      { label: 'Brands', to: paths.brands() },
      { label: 'PC Builder', to: paths.pcBuilder() },
    ],
  },
  { title: 'Account', links: ACCOUNT_LINKS[role] },
  {
    title: 'Support',
    links: [
      { label: 'Help Center', to: paths.help() },
      { label: 'Privacy Policy', to: paths.privacy() },
      { label: 'Terms of Service', to: paths.terms() },
    ],
  },
];

const Footer = () => {
  const role = useAuthStore((s) => (s.isAuthenticated ? s.role : 'visitor'));
  return (
  <footer className="mt-auto print:hidden border-t border-primary-700 bg-primary-800 text-text-inverse">
    <div className="mx-auto grid max-w-7xl grid-cols-2 gap-8 px-4 py-12 sm:px-6 md:grid-cols-4 lg:px-8">
      <div className="col-span-2 space-y-3 md:col-span-1">
        <div className="flex items-center gap-2 font-heading text-xl font-bold text-text-inverse">
          <span className="grid h-8 w-8 place-items-center rounded-md bg-primary-900 text-accent-400">
            PC
          </span>
          {PCCRAFT_LOGO_TEXT}
        </div>
        <p className="text-sm text-text-inverse/80">
          Bangladesh's marketplace for PC components, peripherals, and pre-built rigs.
        </p>
        <ul className="space-y-2 text-sm text-text-inverse/80">
          <li className="flex items-center gap-2">
            <Mail className="h-4 w-4" /> support@pccraft.bd
          </li>
          <li className="flex items-center gap-2">
            <Phone className="h-4 w-4" /> +880 1700 000000
          </li>
          <li className="flex items-center gap-2">
            <MapPin className="h-4 w-4" /> Dhaka, Bangladesh
          </li>
        </ul>
      </div>

      {groupsFor(role).map((group) => (
        <div key={group.title}>
          <h2 className="mb-3 pt-1 text-sm font-semibold uppercase tracking-wide text-text-inverse">
            {group.title}
          </h2>
          <ul className="space-y-2 text-sm text-text-inverse/80">
            {group.links.map((link) => (
              <li key={link.label}>
                <Link to={link.to} className="hover:text-accent-400">
                  {link.label}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>

    <div className="border-t border-primary-700 py-4 text-center text-xs text-text-inverse/70">
      © {new Date().getFullYear()} {PCCRAFT_LOGO_TEXT} Marketplace. All rights reserved.
    </div>
  </footer>
  );
};

export default Footer;

// PrivacyPage — what the app stores and who sees it.
//
// Written from what the code does. Have it reviewed by a lawyer before the
// shop goes live, and update it when the code changes.
import InfoPage from './InfoPage';

const list = (items) => (
  <ul className="list-disc space-y-1 pl-5">
    {items.map((item) => (
      <li key={item}>{item}</li>
    ))}
  </ul>
);

const SECTIONS = [
  {
    heading: 'What we store',
    body: list([
      'Your account: name, email, phone number, and date of birth and gender if you enter them.',
      'Your addresses, orders, returns with their photos, reviews, saved PC builds, cart and wishlist.',
      'Sold-out products you asked us to email you about, until that email is sent.',
      'Products you look at and what you search for, to suggest products and to improve the search.',
      'For vendors: business details, trade licence and national ID, to verify the business.',
    ]),
  },
  {
    heading: 'What stays in your browser',
    body: (
      <p>
        Your browser keeps you signed in, remembers your recent searches and, before you sign in,
        your cart and wishlist. A random number connects the products you look at without an
        account; it doesn’t contain anything about you.
      </p>
    ),
  },
  {
    heading: 'Who sees it',
    body: list([
      'Vendors see the name, phone number and address on the orders they deliver.',
      'Everyone can see your reviews with your name, and the builds you choose to share.',
      'Our team sees accounts, orders and vendor documents to run the marketplace.',
    ]),
  },
  {
    heading: 'Your choices',
    body: (
      <p>
        You can change your details on your profile page. To have your account closed or to ask what
        we store about you, write to the address at the bottom of this page.
      </p>
    ),
  },
];

const PrivacyPage = () => <InfoPage title="Privacy Policy" sections={SECTIONS} />;

export default PrivacyPage;

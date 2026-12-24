// TermsPage — the rules of the marketplace.
//
// Written from what the code does. Have it reviewed by a lawyer before the
// shop goes live, and update it when the code changes.
import InfoPage from './InfoPage';

const SECTIONS = [
  {
    heading: 'The marketplace',
    body: (
      <p>
        PCCraft lists products of independent vendors. The vendor named on the product sells and
        delivers it; we run the platform, review vendors and handle payments and refunds.
      </p>
    ),
  },
  {
    heading: 'Your account',
    body: (
      <p>
        Give correct details, keep your password to yourself and use one account per person or
        business. We may suspend accounts that break these terms or the law.
      </p>
    ),
  },
  {
    heading: 'Orders, prices and payment',
    body: (
      <p>
        The price of an order is the one shown at checkout, including VAT and delivery. You can
        cancel until a vendor starts working on the order. Items that turn out to be unavailable
        are cancelled, and refunded if you already paid.
      </p>
    ),
  },
  {
    heading: 'Returns',
    body: (
      <p>
        You can ask for a return within 7 days of delivery if an item is damaged, defective,
        incomplete, wrong or not as described. Each item can be returned once. Your rights under
        the law are not affected.
      </p>
    ),
  },
  {
    heading: 'Reviews',
    body: (
      <p>
        Only customers who received a product can review it. Write about the product and stay
        civil; we may hide reviews that don’t.
      </p>
    ),
  },
  {
    heading: 'For vendors',
    body: (
      <p>
        You need a valid trade licence and our approval to sell. Describe products truthfully, keep
        stock and specifications up to date, deliver what was ordered and answer returns.
      </p>
    ),
  },
  {
    heading: 'Compatibility checks',
    body: (
      <p>
        The PC Builder compares the specifications vendors enter. It is a help, not a guarantee
        that parts work together.
      </p>
    ),
  },
];

const TermsPage = () => <InfoPage title="Terms of Service" sections={SECTIONS} />;

export default TermsPage;

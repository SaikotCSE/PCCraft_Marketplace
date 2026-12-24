// HelpPage — how buying and selling on PCCraft works.
import { Link } from 'react-router-dom';

import { paths } from '@routes/routePaths';
import { FLAT_SHIPPING_FEE, VAT_RATE } from '@utils/constants';
import InfoPage from './InfoPage';

const LINK = 'font-medium text-accent-500 hover:underline';

const SECTIONS = [
  {
    heading: 'Placing an order',
    body: (
      <p>
        Put products in your cart, then check out with a delivery address. You need a customer
        account; what you collected before signing in is kept. Every order costs a flat ৳
        {FLAT_SHIPPING_FEE} for delivery, and {VAT_RATE * 100}% VAT is added to the price of the
        items.
      </p>
    ),
  },
  {
    heading: 'Paying',
    body: (
      <p>
        You can pay cash on delivery, or choose bKash, Nagad or a card at checkout. Vendors start
        on an order with online payment once it is paid.
      </p>
    ),
  },
  {
    heading: 'Cancelling',
    body: (
      <p>
        You can cancel from the <Link to={paths.orders()} className={LINK}>order page</Link> until
        a vendor starts working on it. A paid order is refunded in full, including delivery.
      </p>
    ),
  },
  {
    heading: 'Returns and refunds',
    body: (
      <>
        <p>
          Ask for a return within 7 days of delivery if an item is damaged, defective, incomplete,
          wrong or not as described. Open the order, choose the item, and add photos if they help.
        </p>
        <p>
          Once the vendor accepts, send the item back and enter the tracking number. After it has
          arrived we refund its price and VAT. You can follow every step under{' '}
          <Link to={paths.returns()} className={LINK}>
            your returns
          </Link>
          .
        </p>
      </>
    ),
  },
  {
    heading: 'Building a PC',
    body: (
      <p>
        The <Link to={paths.pcBuilder()} className={LINK}>PC Builder</Link> compares the parts you
        pick: socket, memory type, sizes and power. It relies on the specifications the vendors
        entered, and tells you when one is missing, so check the manufacturer’s page before you buy
        an expensive part.
      </p>
    ),
  },
  {
    heading: 'Selling on PCCraft',
    body: (
      <p>
        <Link to={paths.registerVendor()} className={LINK}>
          Apply as a vendor
        </Link>{' '}
        with your trade licence and national ID. You can list products as soon as our team has
        approved the application.
      </p>
    ),
  },
];

const HelpPage = () => <InfoPage title="Help Center" sections={SECTIONS} />;

export default HelpPage;

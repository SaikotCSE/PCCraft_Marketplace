// AddressBlock — a delivery address, as saved or as copied onto an order.
const AddressBlock = ({ address, className = '' }) => {
  if (!address?.street_address) {
    return <p className={`text-sm text-text-secondary ${className}`}>No address recorded.</p>;
  }
  return (
    <address className={`text-sm not-italic text-text-secondary ${className}`}>
      <span className="block font-medium text-text-primary">{address.full_name}</span>
      <span className="block">{address.phone}</span>
      <span className="mt-1 block">{address.street_address}</span>
      {address.address_line2 && <span className="block">{address.address_line2}</span>}
      <span className="block">
        {[address.city, address.district].filter(Boolean).join(', ')} {address.postal_code}
      </span>
      <span className="block">{address.country}</span>
    </address>
  );
};

export default AddressBlock;

// Provider evidence for a new paid entitlement. Existing active associations
// are not reclassified by this check; this verifies only a new award.
export const stripeId = value => typeof value === "string" ? value : value?.id;
export const stripeSubscriptionPrice = sub => stripeId(sub?.items?.data?.[0]?.price);
export const invoiceSubscriptionId = invoice => stripeId(invoice?.parent?.subscription_details?.subscription) || stripeId(invoice?.subscription);

export async function confirmedPaidInvoice(stripe, sub, expectedCustomer, expectedPrice) {
  const items = sub?.items?.data;
  if (sub?.status !== "active" || !sub.id || !expectedCustomer || !expectedPrice ||
      stripeId(sub.customer) !== expectedCustomer || !Array.isArray(items) ||
      items.length !== 1 || sub.items.has_more === true || stripeSubscriptionPrice(sub) !== expectedPrice ||
      items[0].quantity !== 1 || !items[0].id) return null;
  const id = stripeId(sub.latest_invoice);
  if (typeof id !== "string" || !/^in_[A-Za-z0-9_]+$/.test(id)) return null;
  // Always retrieve the current provider invoice; never infer payment from
  // an event name, subscription status or a checkout response alone.
  const invoice = await stripe.invoices.retrieve(id);
  if (invoice?.id !== id || invoiceSubscriptionId(invoice) !== sub.id ||
      stripeId(invoice.customer) !== expectedCustomer || invoice.status !== "paid" ||
      invoice.currency !== "usd" || !Number.isSafeInteger(invoice.amount_paid) || invoice.amount_paid <= 0 ||
      invoice.amount_remaining !== 0 || !Array.isArray(invoice.lines?.data) || invoice.lines.has_more === true) return null;
  // An unrelated line (e.g. a one-off charge) is not evidence of payment
  // for the requested plan. The invoice must include a positive exact-plan line.
  const matching = invoice.lines.data.filter(line =>
    (stripeId(line.pricing?.price_details?.price) || stripeId(line.price)) === expectedPrice &&
    (stripeId(line.parent?.subscription_item_details?.subscription) || stripeId(line.subscription)) === sub.id &&
    (stripeId(line.parent?.subscription_item_details?.subscription_item) || stripeId(line.subscription_item)) === items[0].id &&
    Number.isSafeInteger(line.amount) && line.amount > 0 && line.quantity === 1
  );
  return matching.length === 1 ? id : null;
}

import type { Checklist } from './types';

const ORDER_PARTS = ['cart', 'checkout'];

export const website: Checklist = {
  type: 'website',
  decisions: [
    { key: 'purpose', label: 'Main goal', question: 'What is the main job of the website?', options: ['Show information', 'Get enquiries', 'Sell products', 'Take bookings'], impact: 'quote-blocking', active: true },
    { key: 'order_method', label: 'Ordering method', question: 'How will customers order?', options: ['Online cart', 'WhatsApp', 'Phone call', 'No ordering'], impact: 'quote-blocking', active: true },
    { key: 'cart', label: 'Shopping cart', question: 'Should customers be able to save items in a cart?', options: ['Yes', 'No'], impact: 'effort-shaping', active: true },
    { key: 'checkout', label: 'Checkout and payment', question: 'How will customers pay?', options: ['Pay online', 'Cash on delivery', 'Both'], impact: 'quote-blocking', active: true },
    { key: 'whatsapp_number', label: 'WhatsApp number', question: 'Which WhatsApp number should get the orders?', options: ['Current business number', 'A new number'], impact: 'quote-blocking', active: false },
    { key: 'pages', label: 'Number of pages', question: 'How many pages do you need?', options: ['1 page', '2 to 5', '6 to 10', 'More than 10'], impact: 'effort-shaping', active: true },
    { key: 'content', label: 'Text and photos', question: 'Who will give the text and photos?', options: ['I will', 'You will', 'Not ready yet'], impact: 'effort-shaping', active: true },
    { key: 'branding', label: 'Logo and colours', question: 'Do you have a logo and brand colours?', options: ['Yes, both', 'Only a logo', 'No'], impact: 'effort-shaping', active: true },
    { key: 'domain', label: 'Domain and hosting', question: 'Do you have a domain name and hosting?', options: ['Yes, both', 'Only a domain', 'No'], impact: 'detail', active: true },
    { key: 'deadline', label: 'Deadline', question: 'When do you need it?', options: ['Within 2 weeks', 'Within 1 month', 'Later', 'No fixed date'], impact: 'quote-blocking', active: true },
    { key: 'budget', label: 'Budget', question: 'Do you have a budget in mind?', options: ['Yes, a fixed amount', 'I need a price first', 'Not decided'], impact: 'effort-shaping', active: true },
    { key: 'updates', label: 'Updates after launch', question: 'Who will update the website after it goes live?', options: ['I will', 'You will', 'No updates needed'], impact: 'detail', active: true },
  ],
  rules: [
    { when: { key: 'order_method', answer: 'WhatsApp' }, off: ORDER_PARTS, on: ['whatsapp_number'] },
    { when: { key: 'order_method', answer: 'Online cart' }, on: ORDER_PARTS, off: ['whatsapp_number'] },
    { when: { key: 'order_method', answer: 'Phone call' }, off: [...ORDER_PARTS, 'whatsapp_number'] },
    { when: { key: 'order_method', answer: 'No ordering' }, off: [...ORDER_PARTS, 'whatsapp_number'] },
  ],
};

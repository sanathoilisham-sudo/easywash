'use strict';

const api = 'https://easywash-management-production.up.railway.app/api/webhook';
const whatsapp = 'https://wa.me/916009451743';
const planPrices = { Classic: 999, Pro: 1299, 'Pro Plus': 1499, Elite: 2199 };
const weekdays = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const pickupForm = document.querySelector('#pickup-form');
const subscriptionForm = document.querySelector('#subscription-form');
const service = pickupForm.elements.service;
const plan = subscriptionForm.elements.plan;
const weekday = subscriptionForm.elements.weekday;
const secondDay = subscriptionForm.elements.secondDay;
const dateFormatter = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'long', timeZone: 'UTC' });
const monthFormatter = new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' });

async function requestJson(endpoint, options = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);
  try {
    const response = await fetch(api + endpoint, { ...options, signal: controller.signal });
    if (!response.ok) throw new Error('Request failed');
    return await response.json();
  } finally {
    clearTimeout(timeout);
  }
}

function updateService() {
  document.querySelectorAll('[data-details]').forEach(section => {
    const active = section.dataset.details === service.value;
    section.hidden = !active;
    section.querySelectorAll('input, select, textarea').forEach(field => {
      field.disabled = !active;
    });
  });
}

function paintCalendar() {
  const todayParts = new Intl.DateTimeFormat('en-IN', {
    year: 'numeric', month: 'numeric', day: 'numeric', timeZone: 'Asia/Kolkata'
  }).formatToParts(new Date());
  const today = Object.fromEntries(todayParts.map(part => [part.type, Number(part.value)]));
  const monthStart = new Date(Date.UTC(today.year, today.month - 1, 1));
  const firstColumn = (monthStart.getUTCDay() + 6) % 7;
  const days = new Date(Date.UTC(today.year, today.month, 0)).getUTCDate();
  const dates = [];
  const grid = document.querySelector('#calendar-days');
  grid.replaceChildren();
  document.querySelector('#calendar-heading').textContent = monthFormatter.format(monthStart);
  [...weekdays.slice(1), weekdays[0]].forEach(day => {
    const heading = document.createElement('span');
    heading.textContent = day.slice(0, 3);
    heading.className = 'weekday';
    grid.append(heading);
  });
  for (let index = 0; index < firstColumn; index += 1) grid.append(document.createElement('span'));
  for (let day = 1; day <= days; day += 1) {
    const cell = document.createElement('span');
    cell.textContent = day;
    const date = new Date(Date.UTC(today.year, today.month - 1, day));
    const name = weekdays[date.getUTCDay()];
    if (day < today.day) cell.className = 'past';
    if (day >= today.day && (name === weekday.value || name === secondDay.value)) {
      cell.className = 'preferred';
      dates.push(dateFormatter.format(date));
    }
    grid.append(cell);
  }
  const note = document.querySelector('#calendar-note');
  if (!weekday.value && !secondDay.value) {
    note.textContent = 'Choose a weekday to preview pickup dates.';
  } else if (dates.length === 0) {
    note.textContent = 'Your next preferred date is next month. Our team will confirm your first pickup.';
  } else {
    note.textContent = 'Upcoming preferred dates this month · ' + dates.join(', ');
  }
}

function updatePlan() {
  const elite = plan.value === 'Elite';
  if (!elite || weekday.value === secondDay.value) secondDay.value = '';
  secondDay.disabled = !elite;
  document.querySelector('#second-day-field').hidden = !elite;
  Array.from(secondDay.options).forEach(option => {
    option.disabled = Boolean(option.value && option.value === weekday.value);
  });
  paintCalendar();
}

function validContact(form) {
  const { name, phone, address } = form.elements;
  const digits = phone.value.replace(/\D/g, '');
  name.setCustomValidity(name.value.trim().length < 2 ? 'Enter your name.' : '');
  address.setCustomValidity(!address.value.trim() ? 'Enter your pickup address.' : '');
  const validPhone = /^\d{10}$/.test(digits) || /^91\d{10}$/.test(digits);
  phone.setCustomValidity(validPhone ? '' : 'Enter a 10-digit Indian phone number, with or without +91.');
  return form.reportValidity();
}

function contactPayload(data) {
  return {
    name: data.get('name').trim(),
    phone: data.get('phone').trim(),
    address: data.get('address').trim()
  };
}

function showStatus(form, state, message, allowWhatsapp) {
  const status = form.querySelector('.form-status');
  status.dataset.state = state;
  status.textContent = message;
  status.hidden = false;
  if (allowWhatsapp) {
    const link = document.createElement('a');
    link.href = whatsapp;
    link.textContent = 'Message us on WhatsApp';
    status.append(' ', link, '.');
  }
  status.focus();
}

function connectForm(form, { endpoint, payload, resultKey, successMessage, contact }) {
  let pending = false;
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (pending || (contact && !validContact(form))) return;
    const submit = form.querySelector('button[type="submit"]');
    const body = payload(new FormData(form));
    const label = submit.textContent;
    pending = true;
    submit.disabled = true;
    submit.textContent = 'Sending…';
    form.querySelector('.form-status').hidden = true;
    try {
      const result = await requestJson(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
      if (result.success !== true || !result[resultKey]) throw new Error('Missing receipt');
      form.reset();
      updateService();
      updatePlan();
      showStatus(form, 'success', successMessage(String(result[resultKey])));
    } catch {
      showStatus(form, 'error', 'We couldn’t confirm your submission. Your details are still here. Try again or', true);
    } finally {
      pending = false;
      submit.disabled = false;
      submit.textContent = label;
    }
  });
}

function activateLocation() {
  document.querySelectorAll('[data-location]').forEach(button => {
    button.addEventListener('click', () => {
      const field = document.getElementById(button.dataset.location);
      const status = button.nextElementSibling;
      if (!navigator.geolocation) {
        status.textContent = 'Please enter your address or a nearby landmark.';
        return;
      }
      const originalAddress = field.value;
      status.textContent = 'Finding your location…';
      button.disabled = true;
      const reportFailure = () => {
        status.textContent = 'Location unavailable. Please enter your address or a nearby landmark.';
        button.disabled = false;
      };
      navigator.geolocation.getCurrentPosition(async ({ coords }) => {
        const query = new URLSearchParams({
          lat: coords.latitude.toFixed(5), lon: coords.longitude.toFixed(5),
          format: 'jsonv2', zoom: '17'
        });
        try {
          const response = await fetch('https://nominatim.openstreetmap.org/reverse?' + query, {
            signal: AbortSignal.timeout(8000)
          });
          if (!response.ok) throw new Error('Address unavailable');
          const result = await response.json();
          if (!result.display_name) throw new Error('Missing address');
          if (field.value === originalAddress) field.value = result.display_name.slice(0, 500);
          field.setCustomValidity('');
          status.textContent = 'Check your address and add a landmark if needed.';
          button.disabled = false;
        } catch {
          reportFailure();
        }
      }, reportFailure, { timeout: 9000, maximumAge: 120000 });
    });
  });
}

async function loadReviews() {
  try {
    const results = await requestJson('/reviews');
    if (!Array.isArray(results)) return;
    const approved = results.filter(review => review?.name && review.message && Number.isInteger(Number(review.rating)) && Number(review.rating) >= 1 && Number(review.rating) <= 5);
    if (!approved.length) return;
    const cards = approved.slice(0, 6).map(review => {
      const card = document.createElement('figure');
      const stars = document.createElement('p');
      stars.className = 'stars';
      stars.textContent = '★'.repeat(Number(review.rating));
      stars.setAttribute('aria-label', review.rating + ' out of 5 stars');
      const quote = document.createElement('blockquote');
      quote.textContent = review.message;
      const author = document.createElement('figcaption');
      author.textContent = review.name;
      card.append(stars, quote, author);
      return card;
    });
    document.querySelector('#review-list').replaceChildren(...cards);
  } catch {
    // The homepage already contains a selection of customer reviews.
  }
}

function startMotion() {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const hero = document.querySelector('.hero-art img');
  const animateHero = () => {
    if (hero.naturalWidth) hero.classList.add('settling');
  };
  if (hero.complete) animateHero();
  else hero.addEventListener('load', animateHero, { once: true });
  if (!('IntersectionObserver' in window)) return;
  const steps = document.querySelector('.pickup-steps');
  steps.classList.add('pending-motion');
  const observer = new IntersectionObserver(([entry]) => {
    if (entry.isIntersecting) {
      steps.classList.add('in-view');
      observer.disconnect();
    }
  }, { threshold: .25 });
  observer.observe(steps);
}

[weekday, secondDay].forEach(select => {
  select.add(new Option('Choose a day', ''));
  weekdays.forEach(day => select.add(new Option(day, day)));
});
service.addEventListener('change', updateService);
[plan, weekday, secondDay].forEach(field => field.addEventListener('change', updatePlan));

document.querySelectorAll('a[data-service]').forEach(link => {
  link.addEventListener('click', () => {
    service.value = link.dataset.service;
    updateService();
    document.querySelector('#dry-clean-prices').open = service.value === 'dryclean';
  });
});
document.querySelectorAll('a[data-plan]').forEach(link => {
  link.addEventListener('click', () => {
    plan.value = link.dataset.plan;
    updatePlan();
  });
});

[pickupForm, subscriptionForm].forEach(form => {
  form.addEventListener('input', event => {
    if (event.target.matches('input')) event.target.setCustomValidity('');
  });
});

connectForm(pickupForm, {
  endpoint: '/order-request',
  contact: true,
  resultKey: 'lead_id',
  payload(data) {
    const type = data.get('service');
    const details = {
      blanket: () => ({ blanket_count: Number(data.get('blanketCount')) }),
      dryclean: () => ({ items_description: data.get('items').trim() }),
      bulk: () => ({ estimated_weight: data.get('bulkWeight') })
    };
    return {
      ...contactPayload(data),
      service_type: type,
      service_details: details[type](),
      notes: data.get('notes').trim()
    };
  },
  successMessage: id => 'Pickup request received. Reference ' + id + '. We’ll contact you to confirm.'
});

connectForm(subscriptionForm, {
  endpoint: '/subscribe',
  contact: true,
  resultKey: 'lead_id',
  payload(data) {
    const selectedPlan = data.get('plan');
    return {
      ...contactPayload(data),
      plan: selectedPlan,
      planPrice: planPrices[selectedPlan],
      preferredDay: [data.get('weekday'), data.get('secondDay')].filter(Boolean).join(', ')
    };
  },
  successMessage: id => 'Subscription request received. Reference ' + id + '. We’ll contact you to confirm your first pickup.'
});

connectForm(document.querySelector('#review-form'), {
  endpoint: '/review',
  resultKey: 'review_id',
  payload: data => ({
    name: data.get('name').trim(),
    rating: Number(data.get('rating')),
    message: data.get('message').trim()
  }),
  successMessage: () => 'Thank you. Your review was submitted for approval.'
});

updateService();
updatePlan();
activateLocation();
startMotion();
[pickupForm, subscriptionForm, document.querySelector('#calendar-preview'), document.querySelector('#review-panel')].forEach(element => {
  element.hidden = false;
});
loadReviews();

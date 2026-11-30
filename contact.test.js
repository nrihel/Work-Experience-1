/** @jest-environment jsdom */

const http = require('node:http');
jest.mock('./server/support', () => ({ sendToSupport: jest.fn() }));

const app = require('./server');
const { sendToSupport } = require('./server/support');
const contactScriptPath = require.resolve('./public/js/contact.js');
const successMessage = "Thanks, we'll be in touch within one business day.";

let form;
let statusEl;
let button;
let fetchMock;
let startedAt;
let currentTime;
let apiServer;
let apiUrl;

async function submitForm() {
  form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  await Promise.resolve();
  await Promise.resolve();
}

function postToContact(body) {
  return new Promise((resolve, reject) => {
    const request = http.request(apiUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
    }, (response) => {
      let responseBody = '';
      response.setEncoding('utf8');
      response.on('data', (chunk) => {
        responseBody += chunk;
      });
      response.on('end', () => {
        resolve({
          status: response.statusCode,
          body: JSON.parse(responseBody),
        });
      });
    });

    request.on('error', reject);
    request.write(JSON.stringify(body));
    request.end();
  });
}

function fillInContactDetails() {
  form.elements.name.value = 'Taylor Example';
  form.elements.email.value = 'taylor@example.com';
  form.elements.message.value = 'I would like to learn more.';
}

beforeAll(async () => {
  apiServer = app.listen(0);
  await new Promise((resolve) => apiServer.once('listening', resolve));
  apiUrl = `http://127.0.0.1:${apiServer.address().port}/contact`;
});

afterAll(async () => {
  await new Promise((resolve, reject) => {
    apiServer.close((error) => {
      if (error) reject(error);
      else resolve();
    });
  });
});

beforeEach(() => {
  sendToSupport.mockClear();
  document.body.innerHTML = `
    <form id="contact-form">
      <input type="text" name="company_website">
      <input name="name">
      <input name="email">
      <textarea name="message"></textarea>
      <button type="submit">Send message</button>
    </form>
    <p id="form-status"></p>
  `;

  form = document.getElementById('contact-form');
  statusEl = document.getElementById('form-status');
  button = form.querySelector('button[type="submit"]');
  startedAt = 1_000_000;
  currentTime = startedAt;

  jest.spyOn(Date, 'now').mockImplementation(() => currentTime);
  fetchMock = jest.fn().mockResolvedValue({
    json: jest.fn().mockResolvedValue({ ok: true }),
  });
  global.fetch = fetchMock;

  jest.isolateModules(() => {
    require(contactScriptPath);
  });
});

afterEach(() => {
  jest.restoreAllMocks();
  delete global.fetch;
  document.body.innerHTML = '';
});

test.each([
  { kind: 'missing', values: {} },
  { kind: 'empty', values: { formStartedAt: '' } },
  { kind: 'whitespace-only', values: { formStartedAt: '   ' } },
])('silently rejects a $kind formStartedAt without forwarding the submission', async ({ values }) => {
  const result = await postToContact({
    name: 'Taylor Example',
    email: 'taylor@example.com',
    message: 'I would like to learn more.',
    ...values,
  });

  expect(result).toEqual({ status: 200, body: { ok: true } });
  expect(sendToSupport).not.toHaveBeenCalled();
});

test('shows success without submitting when the honeypot is filled', async () => {
  form.elements.company_website.value = 'business';
  currentTime += 5000;

  await submitForm();

  expect(fetchMock).not.toHaveBeenCalled();
  expect(statusEl.textContent).toBe(successMessage);
  expect(statusEl.classList).toContain('form-status--success');
  expect(form.elements.company_website.value).toBe('');
  expect(button.disabled).toBe(false);
});

test('shows success without submitting a completed form under three seconds with an empty honeypot', async () => {
  form.elements.company_website.value = '';
  currentTime += 2999;
  fillInContactDetails();

  await submitForm();

  expect(fetchMock).not.toHaveBeenCalled();
  expect(statusEl.textContent).toBe(successMessage);
  expect(statusEl.classList).toContain('form-status--success');
  expect(button.disabled).toBe(false);
});

test('submits a normal form at three seconds when the honeypot is empty', async () => {
  currentTime += 3000;
  fillInContactDetails();

  await submitForm();

  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(fetchMock).toHaveBeenCalledWith('/contact', expect.objectContaining({
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
  }));
  expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
    company_website: '',
    name: 'Taylor Example',
    email: 'taylor@example.com',
    message: 'I would like to learn more.',
    formStartedAt: startedAt,
  });
  expect(statusEl.textContent).toBe(successMessage);
  expect(statusEl.classList).toContain('form-status--success');
  expect(button.disabled).toBe(false);
});

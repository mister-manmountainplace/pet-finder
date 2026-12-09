const fs = require('fs');
const path = require('path');
const { getKey } = require('../server/getKey');

const notes = fs.readFileSync(path.join(process.cwd(), 'NOTES.md'), 'utf8');
const brief = fs.readFileSync(path.join(process.cwd(), 'BRIEF.md'), 'utf8');
const model = notes.match(/^OpenAI model:\s*(\S+)/m)?.[1] || 'gpt-5.6-luna';

function send(res, status, body) {
  res.status(status).json(body);
}

async function callOpenAI(apiKey, body) {
  const content = [
    { type: 'input_text', text: `${body.prompt}\nSafe location context: ${body.location || 'not provided'}` },
    ...(body.images || []).map((image) => ({
      type: 'input_image',
      image_url: `data:${image.mimeType || 'image/jpeg'};base64,${image.base64}`,
    })),
  ];

  return fetch('https://api.openai.com/v1/responses', {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model,
      instructions: brief,
      input: [{ role: 'user', content }],
    }),
  });
}

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') return send(res, 405, { error: { message: 'Use POST for Pet Finder AI requests.' } });

  try {
    const body = req.body || {};
    if (!body.prompt) throw new Error('Pet Finder needs a question before asking the AI.');

    let { apiKey } = await getKey();
    let response = await callOpenAI(apiKey, body);
    if (response.status === 401) {
      ({ apiKey } = await getKey({ forceRefresh: true }));
      response = await callOpenAI(apiKey, body);
    }

    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error?.message || 'The AI could not answer right now.');
    const answer = result.output_text || result.output?.flatMap((item) => item.content || []).map((item) => item.text).filter(Boolean).join('\n');
    if (!answer) throw new Error('The AI returned no answer.');
    return send(res, 200, { answer });
  } catch (error) {
    return send(res, 502, { error: { message: error.message || 'The AI helper could not answer.' } });
  }
};

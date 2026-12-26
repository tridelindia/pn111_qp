const { ConfidentialClientApplication } = require('@azure/msal-node');

const requiredVariables = [
  'AZURE_TENANT_ID',
  'AZURE_CLIENT_ID',
  'AZURE_CLIENT_SECRET',
  'MAIL_FROM_ADDRESS'
];

for (const variable of requiredVariables) {
  if (!process.env[variable]) {
    throw new Error(`Missing environment variable: ${variable}`);
  }
}

const msalClient = new ConfidentialClientApplication({
  auth: {
    clientId: process.env.AZURE_CLIENT_ID,
    authority: `https://login.microsoftonline.com/${process.env.AZURE_TENANT_ID}`,
    clientSecret: process.env.AZURE_CLIENT_SECRET
  }
});

// Get Microsoft Graph access token
async function getAccessToken() {
  const tokenResponse = await msalClient.acquireTokenByClientCredential({
    scopes: ['https://graph.microsoft.com/.default']
  });

  if (!tokenResponse?.accessToken) {
    throw new Error('Microsoft Graph access token was not received');
  }

  return tokenResponse.accessToken;
}

// Send an email using Microsoft Graph
async function sendEmail(to, subject, htmlContent) {
  if (!to || !subject || !htmlContent) {
    throw new Error('Recipient, subject and email content are required');
  }

  const accessToken = await getAccessToken();

  const senderEmail = process.env.MAIL_FROM_ADDRESS;
  const senderName = process.env.MAIL_FROM_NAME || 'TEMS Notifications';

  const response = await fetch(
    `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(senderEmail)}/sendMail`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        message: {
          subject,
          body: {
            contentType: 'HTML',
            content: htmlContent
          },
          from: {
            emailAddress: {
              address: senderEmail,
              name: senderName
            }
          },
          toRecipients: [
            {
              emailAddress: {
                address: to
              }
            }
          ]
        },
        saveToSentItems: true
      })
    }
  );

  if (!response.ok) {
    const errorDetails = await response.text();

    throw new Error(
      `Microsoft Graph returned ${response.status}: ${errorDetails}`
    );
  }

  console.log(`Email accepted by Microsoft Graph for ${to}`);

  return true;
}

module.exports = {
  getAccessToken,
  sendEmail
};

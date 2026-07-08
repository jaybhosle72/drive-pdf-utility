document.addEventListener('DOMContentLoaded', async () => {
  const statusDot = document.getElementById('status-dot');
  const statusText = document.getElementById('status-text');
  const driveBtn = document.getElementById('drive-btn');
  
  // Check active tab properties
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab && tab.url && tab.url.includes('drive.google.com')) {
      statusDot.classList.add('active');
      statusText.textContent = "Active on Google Drive";
      statusText.classList.add('active');
    } else {
      statusDot.classList.remove('active');
      statusText.textContent = "Ready (Open Drive to use)";
      statusText.classList.remove('active');
    }
  } catch (err) {
    statusDot.classList.remove('active');
    statusText.textContent = "Extension Ready";
    statusText.classList.remove('active');
  }

  // Navigate to drive on button click
  driveBtn.addEventListener('click', () => {
    chrome.tabs.create({ url: 'https://drive.google.com/' });
  });
});

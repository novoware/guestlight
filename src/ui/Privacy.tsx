// What this copy of GuestLight keeps and sends. Whoever deploys it runs it, so the page speaks of
// "the operator" and takes their contact from the build (VITE_PRIVACY_CONTACT).

import { Wordmark } from './Brand';

function Contact({ contact = '' }: { contact?: string }) {
  const value = contact.trim();
  if (/^https:\/\/\S+$/.test(value)) return <p><a href={value}>Contact the operator of this site</a></p>;
  if (/^[^\s:@]+@[^\s:@]+\.[^\s:@]+$/.test(value)) return <p>Contact the operator of this site: <a href={`mailto:${value}`}>{value}</a></p>;
  return <p>Ask whoever invited you to the party, or whoever runs this site.</p>;
}

export default function Privacy({ contact, appCheck }: { contact?: string; appCheck?: boolean }) {
  return (
    <main className="screen privacy">
      <Wordmark height={48} />
      <h1>Privacy</h1>
      <p>
        GuestLight is open-source party karaoke. Each copy is run by its own operator, who holds its data in their own
        Google Firebase project. It has no ads and no analytics.
      </p>

      <h2>If you are a guest</h2>
      <ul>
        <li>You do not need an account. Firebase gives your phone a random ID so the party knows which songs are yours.</li>
        <li>The party holds the name and icon you pick, the songs in the list, and the last 50 songs sung. The host and other guests can see them.</li>
        <li>A party is deleted when the host ends it. One left running expires 12 hours after it was last used, and is deleted the next time the host opens the TV screen.</li>
        <li>If you add a song by YouTube link, the video’s ID is sent to YouTube to look up its title. Once sung, the host keeps its title and channel, without your name, until they dismiss it; Studio deletes those older than 30 days when the host opens it.</li>
        <li>Your phone remembers your name, your icon, your random ID and a copy of the song library. Clearing this site’s data removes them.</li>
      </ul>

      <h2>If you are a host</h2>
      <ul>
        <li>You sign in with Google. Firebase keeps your name, email address and picture.</li>
        <li>Your song library is stored in the operator’s Firebase project. Guests at your party can read it.</li>
        <li>Your YouTube and AI keys stay in your browser.</li>
        <li>If you use the AI curator, song titles, singers, your request and public video titles are sent to the AI service you choose (Gemini, Claude or ChatGPT).</li>
        <li>If you look for singer photos, singers’ names are sent to Wikipedia, and guests’ phones load the photos from Wikimedia.</li>
        <li>
          If you connect Google Drive, copies of your library go to a hidden folder in your Drive that only GuestLight can open.
          You can remove that access in your <a href="https://myaccount.google.com/permissions">Google account permissions</a>.
        </li>
      </ul>

      <h2>YouTube and Google</h2>
      <p>
        GuestLight uses YouTube API Services to find and play videos. By using it you agree to the{' '}
        <a href="https://www.youtube.com/t/terms">YouTube Terms of Service</a>. Google handles what it receives under the{' '}
        <a href="https://policies.google.com/privacy">Google Privacy Policy</a>. YouTube’s player may store cookies or similar
        data on your device. The site is served by a web host, such as GitHub Pages, which may log visitors’ IP addresses.
      </p>

      {appCheck && (
        <p>
          This site is protected by reCAPTCHA Enterprise, which checks that requests come from it. The Google{' '}
          <a href="https://policies.google.com/privacy">Privacy Policy</a> and{' '}
          <a href="https://policies.google.com/terms">Terms of Service</a> apply.
        </p>
      )}

      <h2>Questions or deletion</h2>
      <Contact contact={contact} />
    </main>
  );
}

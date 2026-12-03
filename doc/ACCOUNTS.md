# Customer accounts setup (optional)

Customer accounts are **off by default**. Guest checkout, cart, orders, and tracking
work without them.

## English

1. Open **Admin → Settings → Customer accounts** and enable the feature.
2. **Google sign-in**
   - In Google Cloud Console, create/select a project.
   - Configure the OAuth consent screen as **External** and publish the app
     (**In production**) so customers outside your test list can sign in.
   - Create an **OAuth client ID → Web application**.
   - Add the authorized redirect URI: `https://<your-shop-domain>/api/account/google/callback`
   - Copy the **Client ID** into Admin → Settings.
   - Add the **Client secret** as the Worker secret `GOOGLE_CLIENT_SECRET`
     (Cloudflare dashboard → Worker → Settings → Variables and Secrets, or
     `wrangler secret put` by the owner). Never put it in `site.config.ts`.
3. **Email magic links (optional)**
   - Create a free Resend account and API key.
   - Verify the sending domain in Resend.
   - Put the from address in Admin → Settings and the API key in the Worker
     secret `RESEND_API_KEY`.
   - The email link is a one-time 15-minute link. It only works in the browser
     that requested it.
4. Open `/account`, sign in, and test a saved address, an order claim, and
   signing out. If accounts are disabled again, account pages and account APIs
   return 404 and signed-in order access stops.

Do not send real customer data to a test Pixel/email setup. Customer sessions
are signed cookies valid for 30 days; changing `ADMIN_PASSPHRASE` signs everyone
out.

## বাংলা

কাস্টমার অ্যাকাউন্ট **ডিফল্টভাবে বন্ধ**। এটি ছাড়াও গেস্ট চেকআউট, কার্ট, অর্ডার
ও ট্র্যাকিং আগের মতো কাজ করবে।

১. **Admin → Settings → Customer accounts** খুলে চালু করুন।
২. **Google সাইন-ইন**
   - Google Cloud Console-এ একটি প্রজেক্ট তৈরি/নির্বাচন করুন।
   - OAuth consent screen **External** করুন এবং অ্যাপটি **In production** অবস্থায়
     publish করুন, যাতে বাইরের কাস্টমাররা সাইন ইন করতে পারে।
   - **OAuth client ID → Web application** তৈরি করুন।
   - Authorized redirect URI দিন: `https://<আপনার-দোকানের-ডোমেইন>/api/account/google/callback`
   - **Client ID** Admin → Settings-এ বসান।
   - **Client secret** Worker secret `GOOGLE_CLIENT_SECRET` হিসেবে যোগ করুন
     (Cloudflare dashboard → Worker → Settings → Variables and Secrets, অথবা
     মালিক `wrangler secret put` দিয়ে)। `site.config.ts`-এ কখনো রাখবেন না।
৩. **ইমেইল ম্যাজিক লিংক (ঐচ্ছিক)**
   - Resend-এ ফ্রি অ্যাকাউন্ট ও API key তৈরি করুন।
   - Resend-এ প্রেরকের ডোমেইন verify করুন।
   - Admin → Settings-এ from address এবং Worker secret `RESEND_API_KEY` দিন।
   - লিংকটি একবার ব্যবহারযোগ্য, ১৫ মিনিটের; যে ব্রাউজারে অনুরোধ করা হয়েছে
     সেখানেই কাজ করবে।
৪. `/account` খুলে সাইন ইন করুন; একটি সংরক্ষিত ঠিকানা, অর্ডার claim ও সাইন আউট
   পরীক্ষা করুন। অ্যাকাউন্ট বন্ধ করলে account পেজ/API 404 দেবে এবং signed-in
   order access বন্ধ হবে।

আসল কাস্টমার ডেটা টেস্ট Pixel/ইমেইল সেটআপে পাঠাবেন না। কাস্টমার সেশন ৩০ দিনের
signed cookie; `ADMIN_PASSPHRASE` বদলালে সবাই সাইন আউট হয়ে যাবে।

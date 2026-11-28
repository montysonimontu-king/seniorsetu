# SeniorSetu
Plain HTML/CSS/JS + Supabase. Koi build step nahi.

## 1. Supabase
**Ho chuka hai:** project `seniorsetu` (ap-south-1) mein database set hai aur `config.js` bhara hua hai. SQL files dobara NA chalayein. Neeche ke SQL wale step sirf naye project ke liye hain.
1. Naya project banayein. SQL Editor mein `supabase/schema.sql` poori chalayein (sirf naye project mein; pack wali purani schema na chalayein). Uske baad `supabase/features.sql`, phir `supabase/more.sql` chalayein.
2. Authentication > Sign In / Providers: Email aur "Confirm email" ON rakhein.
3. Project Settings > API se URL aur anon/publishable key `config.js` mein daalein. `service_role` / secret key KABHI nahi.
4. `config.js` mein SUPPORT_EMAIL bhi daalein.

## 2. GitHub aur Vercel
1. ZIP extract karein. `seniorsetu` folder ke ANDAR ki files GitHub repo mein upload karein (ZIP khud nahi). `index.html` repo ke root mein ho.
2. Vercel > Add New > Project > repo import. Framework Preset: Other. Build command khali. Deploy.
3. Supabase > Authentication > URL Configuration mein Site URL aur Redirect URL mein apna Vercel link daalein (email confirm aur password reset ke liye).

## 3. Admin
Website par us email se normal signup karke email confirm karein. Phir Supabase SQL Editor mein:

    update public.user_profiles set role = 'admin'
    where id = (select id from auth.users where email = 'AAPKA_EMAIL');

Admin page: `/#/admin`. Password code mein kahin nahi likhna hai.

## 4. Payment
Shuru mein BAND hai. Chalu karne se pehle: UPI account business payment le sakta hai ya nahi, niyam/tax, aur 18+ ya guardian ki jaanch karein.
UTR saboot nahi hai: apni bank/UPI history mein UTR, amount aur paise aana milakar hi Verify karein.
48 ghante wali expiry tab lagti hai jab admin dashboard kholta hai. Refund aur withdrawal ke paise aap khud bhejte hain.

## Launch se pehle
- [ ] Do-teen test accounts se poora flow chalayein
- [ ] Terms / Privacy / Refund draft ko jaankar se check karwayein
- [ ] Supabase Auth rate limits aur CAPTCHA dekhein

## Account delete
Request aane par senior profile hide ho jati hai. Data aur Storage files admin ko Supabase se manually hatane hote hain
(pehle baaki refund / withdrawal nipta lein). "Photo hatayein" file ko Storage se delete nahi karta.

## Abhi nahi bana
Payment gateway (Razorpay), webhook aur automatic refund; Next.js/TypeScript; email notifications; doosre admin ko invite;
OTP; seed/demo data. Login rate limit aur CAPTCHA Supabase settings se lagayein (website mein sirf request aur report ki limit hai).
Explore ke filters aur pagination browser mein chalte hain, bahut zyada profiles par server pagination chahiye hogi.
`.env` ki jagah `config.js` use hota hai. Photo upload se pehle preview nahi hai.

## Testing
Browser mein signup se withdrawal, block, dobara login aur delete request tak ka flow local PostgreSQL ke saath chalaya gaya.
Supabase ka auth, API aur storage test mein nakli (stand-in) the. Search ke alawa har filter, password reset, email confirm,
asli file upload/dekhna, UPI link aur Vercel test NAHI hue.

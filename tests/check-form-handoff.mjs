/* Gate: a generated page that collects details in a form and offers no way out of the page is a message
   the visitor believes was sent. The detector that enforces this in functions/api/forge.js is tested here,
   including the exact shape that shipped: a contact form with a thank-you line and no handoff. */
import {formsWithoutHandoff} from '../functions/api/_forms.js';
const cases=[
  {name:'contact form with a thank-you and no handoff (the shipped defect)', want:['contact.html'],
   files:[{path:'contact.html',content:'<form><input name="n"><button>Send Message</button></form><p>Thank you for reaching out! We will respond shortly.</p>'}]},
  {name:'order form ending in wa.me', want:[],
   files:[{path:'shop.html',content:'<form id="o"></form><script>window.open("https://wa.me/?text=x")</script>'}]},
  {name:'contact form ending in mailto', want:[],
   files:[{path:'contact.html',content:'<form></form><a href="mailto:a@b.c">mail</a>'}]},
  {name:'enrollment form saved only in localStorage', want:['courses.html'],
   files:[{path:'courses.html',content:'<form><select></select></form><p>Registration Submitted!</p>'}]},
  {name:'form markup inside a non-html file is not a page', want:[],
   files:[{path:'app.js',content:'document.body.innerHTML="<form></form>"'}]},
  {name:'two pages, one broken', want:['b.html'],
   files:[{path:'a.html',content:'<form></form><a href="https://wa.me/201234?text=x">w</a>'},{path:'b.html',content:'<form></form><p>Thanks!</p>'}]}
];
let bad=0,flagged=0;
const FLOOR=6;
if(cases.length<FLOOR){console.log('FORM-HANDOFF GATE RED: only '+cases.length+' cases, floor is '+FLOOR);process.exit(1)}
for(const c of cases){
  const got=formsWithoutHandoff(c.files);
  flagged+=got.length;
  const ok=JSON.stringify(got)===JSON.stringify(c.want);
  if(!ok){bad++;console.log('FAIL: '+c.name+' -> got '+JSON.stringify(got)+' want '+JSON.stringify(c.want))}
}
console.log('form handoff gate: '+cases.length+' cases, '+flagged+' pages flagged, '+bad+' wrong');
if(bad){console.log('FORM-HANDOFF GATE RED');process.exit(1)}
console.log('FORM-HANDOFF GATE GREEN');

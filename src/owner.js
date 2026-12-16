import { editor } from './settings-editor.js';
const login = document.querySelector('#login');
const section = document.querySelector('section');
const url = window.FRIENDS_API+'/owner/settings';
document.querySelector('#logout').onclick = () => location.reload();
if (window.isSecureContext && location.protocol !== 'file:') {
  login.querySelector('button').disabled = false;
  login.querySelector('[role=status]').textContent = '';
} else {
  login.querySelector('[role=status]').textContent = 'Open the owner page over HTTPS.';
}
login.onsubmit = async event => {
  event.preventDefault();
  if (!window.isSecureContext || location.protocol === 'file:') return;
  const status = login.querySelector('[role=status]');
  status.textContent = 'Signing in…';
  login.querySelector('button').disabled = true;
  try {
    const Authorization = 'Basic '+btoa(login.elements.username.value+':'+login.elements.password.value);
    login.reset();
    async function request(body) {
      const response = await fetch(url,{method:body?'POST':'GET',headers:{Authorization,'Content-Type':'application/json'},
        body:body && JSON.stringify(body),redirect:'error',credentials:'omit',cache:'no-store'});
      if (!response.ok) throw Error(({401:'Check your user ID and password.',409:'Defaults changed elsewhere. Reload and sign in again.',
        429:'Too many requests. Please wait a minute.'})[response.status] || 'Settings service unavailable.');
      return response.json();
    }
    let state = await request();
    editor(document.querySelector('#publish'),{owner:true,countries:state.countries,read:slug=>state.defaults[slug],
      async save(slug,values) {
        const defaults = {...state.defaults,[slug]:values};
        if (!Object.keys(values).length) delete defaults[slug];
        state = await request({defaults,version:state.version});
        return true;
      }});
    login.hidden = true;
    section.hidden = false;
    section.querySelector('select').focus();
  } catch (error) { status.textContent = error.message; }
  finally { login.querySelector('button').disabled = false; }
};

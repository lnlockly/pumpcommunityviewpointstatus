(()=>{
 const sidebar=document.querySelector('.app-sidebar');
 const toggle=document.querySelector('#sidebar-toggle');
 if(!sidebar||!toggle)return;
 const root=document.documentElement;
 function setExpanded(expanded){
  root.classList.toggle('sidebar-expanded',expanded);
  toggle.setAttribute('aria-expanded',String(expanded));
  toggle.setAttribute('aria-label',expanded?'Collapse sidebar':'Expand sidebar');
  toggle.title=expanded?'Collapse sidebar':'Expand sidebar';
  try{localStorage.setItem('rewards-sidebar-expanded',String(expanded))}catch{}
 }
 let expanded=false;
 try{expanded=localStorage.getItem('rewards-sidebar-expanded')==='true'}catch{}
 setExpanded(expanded);
 toggle.addEventListener('click',()=>setExpanded(!root.classList.contains('sidebar-expanded')));
 sidebar.addEventListener('keydown',event=>{if(event.key==='Escape'){setExpanded(false);toggle.focus()}});
 const links=[...sidebar.querySelectorAll('nav a')];
 function selectLink(){
  const hash=location.hash||'#top';
  links.forEach(link=>{
   const selected=link.getAttribute('href')===hash;
   link.classList.toggle('selected',selected);
   if(selected)link.setAttribute('aria-current','page');else link.removeAttribute('aria-current');
  });
 }
 links.forEach(link=>{link.title=link.textContent.trim();link.setAttribute('aria-label',link.textContent.trim())});
 window.addEventListener('hashchange',selectLink);selectLink();
})();

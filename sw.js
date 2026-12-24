// App shell: show the cached copy at once, fetch a fresh one in the background. Data calls (script.google.com) are never cached here.
var C='pl-shell-4',SHELL=['./','index.html','style.css?v=4','app.js?v=4','manifest.webmanifest'];
self.addEventListener('install',function(e){e.waitUntil(caches.open(C).then(function(c){return c.addAll(SHELL)}).then(function(){return self.skipWaiting()}))});
self.addEventListener('activate',function(e){e.waitUntil(caches.keys().then(function(k){return Promise.all(k.filter(function(x){return x!==C}).map(function(x){return caches.delete(x)}))}).then(function(){return self.clients.claim()}))});
self.addEventListener('fetch',function(e){
  var u=new URL(e.request.url); if(e.request.method!=='GET'||u.origin!==location.origin)return;
  var key=u.pathname.endsWith('/')||u.pathname.endsWith('index.html')?'index.html':e.request;
  e.respondWith(caches.open(C).then(function(c){return c.match(key,{ignoreSearch:key==='index.html'}).then(function(hit){
    var net=fetch(e.request).then(function(r){if(r.ok)c.put(key,r.clone());return r}).catch(function(){return hit});
    return hit||net})}))});

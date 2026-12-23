const page = document.getElementById('page');
const authForm = document.getElementById('auth');
const nav = document.getElementById('nav');
const message = document.getElementById('message');
let me = null; // the logged-in user

// Send a request to the backend.
async function api(url, method = 'GET', body) {
  const res = await fetch('/api' + url, {
    method,
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + localStorage.getItem('token')
    },
    body: body ? JSON.stringify(body) : undefined
  });
  const data = await res.json();
  if (!res.ok) {
    if (res.status === 401 && me) logoutLocally();
    throw new Error(data.error);
  }
  return data;
}

// Create an HTML element. Text is added safely (users cannot inject HTML).
function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

// Run an action and show any error on screen.
async function run(action) {
  message.hidden = true;
  try {
    await action();
  } catch (error) {
    message.textContent = error.message;
    message.hidden = false;
  }
}

// ---------- Building the page ----------

function followButton(user) {
  return el('button', {
    textContent: user.isFollowing ? 'Unfollow' : 'Follow',
    className: user.isFollowing ? 'secondary' : '',
    onclick: () => run(async () => {
      await api(`/users/${user.id}/follow`, 'POST');
      await render();
    })
  });
}

function profileCard(user) {
  const card = el('div', { className: 'card' },
    el('div', { className: 'row' },
      el('a', { className: 'author', href: `#/user/${user.id}`, textContent: '@' + user.username }),
      user.id === me.id ? '' : followButton(user)),
    el('p', { className: 'content', textContent: user.bio || 'No bio yet.' }),
    el('div', { className: 'muted', textContent: `${user.followers} followers · ${user.following} following` }));
  return card;
}

function bioForm() {
  const input = el('input', { value: me.bio, placeholder: 'Write your bio', maxLength: 160 });
  return el('form', {
    className: 'card',
    onsubmit: e => {
      e.preventDefault();
      run(async () => {
        await api('/me', 'PUT', { bio: input.value });
        await render();
      });
    }
  }, input, el('button', { textContent: 'Save bio' }));
}

function newPostForm() {
  const input = el('textarea', { placeholder: "What's on your mind?", maxLength: 500, rows: 3 });
  return el('form', {
    className: 'card',
    onsubmit: e => {
      e.preventDefault();
      run(async () => {
        await api('/posts', 'POST', { content: input.value });
        await render();
      });
    }
  }, input, el('button', { textContent: 'Post' }));
}

function postCard(post) {
  const like = el('button', {
    textContent: `${post.liked ? '♥ Liked' : '♡ Like'} (${post.likes})`,
    className: post.liked ? '' : 'secondary',
    onclick: () => run(async () => {
      await api(`/posts/${post.id}/like`, 'POST');
      await render();
    })
  });

  const actions = el('div', { className: 'actions' }, like);
  if (post.user_id === me.id) {
    actions.append(el('button', {
      textContent: 'Delete',
      className: 'secondary',
      onclick: () => confirm('Delete this post?') && run(async () => {
        await api(`/posts/${post.id}`, 'DELETE');
        await render();
      })
    }));
  }

  const comments = post.comments.map(c => el('div', { className: 'comment' },
    el('a', { className: 'author', href: `#/user/${c.user_id}`, textContent: '@' + c.username }),
    ' ' + c.content));

  const input = el('input', { placeholder: 'Write a comment', maxLength: 300, required: true });
  const form = el('form', {
    className: 'comment-form',
    onsubmit: e => {
      e.preventDefault();
      run(async () => {
        await api(`/posts/${post.id}/comments`, 'POST', { content: input.value });
        await render();
      });
    }
  }, input, el('button', { textContent: 'Send' }));

  // The database stores time in UTC, so add "Z" before converting to local time.
  const time = new Date(post.created_at.replace(' ', 'T') + 'Z').toLocaleString();

  return el('div', { className: 'card' },
    el('div', { className: 'row' },
      el('a', { className: 'author', href: `#/user/${post.user_id}`, textContent: '@' + post.username }),
      el('span', { className: 'muted', textContent: time })),
    el('p', { className: 'content', textContent: post.content }),
    actions, ...comments, form);
}

// Decide what to show based on the address (#/, #/users, #/user/3 ...).
async function render() {
  if (!me) return;
  me = await api('/me');
  const [, route, id] = location.hash.split('/');
  const parts = [];

  if (route === 'users') {
    const users = await api('/users');
    parts.push(...users.map(profileCard));
  } else {
    let query = '';
    if (route === 'me' || route === 'user') {
      const user = route === 'me' ? me : await api(`/users/${id}`);
      parts.push(profileCard(user));
      if (user.id === me.id) parts.push(bioForm());
      query = `?user=${user.id}`;
    } else {
      if (route === 'following') query = '?feed=following';
      parts.push(newPostForm());
    }
    const posts = await api('/posts' + query);
    parts.push(...posts.map(postCard));
    if (!posts.length) parts.push(el('p', { className: 'muted', textContent: 'No posts yet.' }));
  }

  page.replaceChildren(...parts);
}

// ---------- Login and logout ----------

function logoutLocally() {
  localStorage.removeItem('token');
  me = null;
  page.replaceChildren();
  nav.hidden = true;
  authForm.hidden = false;
}

async function start() {
  if (!localStorage.getItem('token')) return logoutLocally();
  try {
    me = await api('/me');
  } catch {
    return logoutLocally();
  }
  authForm.hidden = true;
  nav.hidden = false;
  await render();
}

authForm.onsubmit = e => {
  e.preventDefault();
  const action = e.submitter?.value || 'login';
  run(async () => {
    const data = await api('/' + action, 'POST', {
      username: document.getElementById('username').value,
      password: document.getElementById('password').value
    });
    localStorage.setItem('token', data.token);
    authForm.reset();
    await start();
  });
};

document.getElementById('logout').onclick = () => run(async () => {
  await api('/logout', 'POST');
  logoutLocally();
});

window.onhashchange = () => run(render);
start();

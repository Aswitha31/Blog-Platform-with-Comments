const authView = document.getElementById('auth-view');
const dashboardView = document.getElementById('dashboard-view');
const loginTab = document.getElementById('login-tab');
const registerTab = document.getElementById('register-tab');
const loginForm = document.getElementById('login-form');
const registerForm = document.getElementById('register-form');
const logoutBtn = document.getElementById('logout-btn');
const postForm = document.getElementById('post-form');
const postTitleInput = document.getElementById('post-title');
const postContentInput = document.getElementById('post-content');
const composerTitle = document.getElementById('composer-title');
const cancelEditBtn = document.getElementById('cancel-edit-btn');
const postsContainer = document.getElementById('posts-container');
const welcomeName = document.getElementById('welcome-name');

let editingPostId = null;
let currentUser = null;

function setActiveAuthTab(tab) {
  const isLogin = tab === 'login';
  loginTab.classList.toggle('active', isLogin);
  registerTab.classList.toggle('active', !isLogin);
  loginForm.classList.toggle('active', isLogin);
  registerForm.classList.toggle('active', !isLogin);
}

function getToken() {
  return localStorage.getItem('blogToken');
}

function saveToken(token) {
  localStorage.setItem('blogToken', token);
}

function clearToken() {
  localStorage.removeItem('blogToken');
}

async function api(path, options = {}) {
  const headers = {
    'Content-Type': 'application/json',
    ...(options.headers || {}),
  };

  const token = getToken();
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const response = await fetch(path, {
    ...options,
    headers,
    body: options.body ? JSON.stringify(options.body) : undefined,
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error || 'Something went wrong.');
  }

  return data;
}

function renderPosts(posts) {
  if (!posts.length) {
    postsContainer.innerHTML = '<div class="card post-card"><p>No posts yet. Be the first to share something.</p></div>';
    return;
  }

  postsContainer.innerHTML = posts
    .map((post) => {
      const isOwner = currentUser && currentUser.id === post.user_id;
      const date = new Date(post.created_at).toLocaleString();
      const comments = post.comments || [];
      const commentsMarkup = comments.length
        ? comments
            .map((comment) => {
              const canDeleteComment = currentUser && currentUser.id === comment.user_id;
              return `
                <div class="comment-item">
                  <div class="comment-row">
                    <strong>${escapeHtml(comment.author_name)}</strong>
                    ${canDeleteComment ? `<button class="icon-btn" data-action="delete-comment" data-id="${comment.id}" type="button">Delete</button>` : ''}
                  </div>
                  <div class="post-meta">${new Date(comment.created_at).toLocaleString()}</div>
                  <div>${escapeHtml(comment.content)}</div>
                </div>
              `;
            })
            .join('')
        : '<div class="post-meta">No comments yet.</div>';

      return `
        <article class="card post-card" data-id="${post.id}">
          <div class="post-head">
            <div>
              <h3>${escapeHtml(post.title)}</h3>
              <div class="post-meta">By ${escapeHtml(post.author_name)} • ${date}</div>
            </div>
            ${isOwner ? `<div class="action-group"><button class="icon-btn" data-action="edit" data-id="${post.id}" type="button">Edit</button><button class="icon-btn" data-action="delete" data-id="${post.id}" type="button">Delete</button></div>` : ''}
          </div>
          <p class="post-content">${escapeHtml(post.content)}</p>
          <div class="comment-section">
            <div class="post-meta">${comments.length} comments</div>
            <div class="comment-list">${commentsMarkup}</div>
            <form class="comment-form" data-post-id="${post.id}">
              <textarea name="content" placeholder="Write a comment..." required></textarea>
              <button class="submit-btn" type="submit">Post comment</button>
            </form>
          </div>
        </article>
      `;
    })
    .join('');
}

function escapeHtml(value) {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

async function loadPosts() {
  try {
    const posts = await api('/api/posts');
    renderPosts(posts);
  } catch (error) {
    alert(error.message);
  }
}

function showDashboard(user) {
  currentUser = user;
  welcomeName.textContent = `Stories • ${user.username}`;
  authView.classList.remove('active');
  dashboardView.classList.add('active');
}

function showAuth() {
  currentUser = null;
  authView.classList.add('active');
  dashboardView.classList.remove('active');
  setActiveAuthTab('login');
}

async function boot() {
  const token = getToken();
  if (token) {
    try {
      const result = await api('/api/auth/me');
      showDashboard(result.user);
      await loadPosts();
    } catch (error) {
      clearToken();
      showAuth();
    }
  } else {
    showAuth();
  }
}

async function handleLogin(event) {
  event.preventDefault();
  const formData = new FormData(loginForm);
  const payload = {
    email: formData.get('email'),
    password: formData.get('password'),
  };

  try {
    const result = await api('/api/login', { method: 'POST', body: payload });
    saveToken(result.token);
    showDashboard(result.user);
    await loadPosts();
  } catch (error) {
    alert(error.message);
  }
}

async function handleRegister(event) {
  event.preventDefault();
  const formData = new FormData(registerForm);
  const payload = {
    username: formData.get('username'),
    email: formData.get('email'),
    password: formData.get('password'),
  };

  try {
    const result = await api('/api/register', { method: 'POST', body: payload });
    saveToken(result.token);
    showDashboard(result.user);
    await loadPosts();
    registerForm.reset();
  } catch (error) {
    alert(error.message);
  }
}

function resetComposer() {
  postForm.reset();
  editingPostId = null;
  composerTitle.textContent = 'Create post';
  cancelEditBtn.classList.add('hidden');
}

async function handlePostSubmit(event) {
  event.preventDefault();
  const formData = new FormData(postForm);
  const title = formData.get('title')?.trim();
  const content = formData.get('content')?.trim();

  if (!title || !content) {
    return;
  }

  try {
    if (editingPostId) {
      await api(`/api/posts/${editingPostId}`, { method: 'PUT', body: { title, content } });
    } else {
      await api('/api/posts', { method: 'POST', body: { title, content } });
    }

    resetComposer();
    await loadPosts();
  } catch (error) {
    alert(error.message);
  }
}

async function handleDeletePost(postId) {
  if (!window.confirm('Delete this post?')) {
    return;
  }

  try {
    await api(`/api/posts/${postId}`, { method: 'DELETE' });
    await loadPosts();
  } catch (error) {
    alert(error.message);
  }
}

async function handleEditPost(postId) {
  try {
    const { post } = await api(`/api/posts/${postId}`);
    postTitleInput.value = post.title;
    postContentInput.value = post.content;
    editingPostId = post.id;
    composerTitle.textContent = 'Edit post';
    cancelEditBtn.classList.remove('hidden');
    postTitleInput.focus();
  } catch (error) {
    alert(error.message);
  }
}

async function handleCommentSubmit(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const postId = form.dataset.postId;
  const content = form.content.value.trim();

  if (!content) {
    return;
  }

  try {
    await api(`/api/posts/${postId}/comments`, { method: 'POST', body: { content } });
    await loadPosts();
  } catch (error) {
    alert(error.message);
  }
}

async function handleDeleteComment(commentId) {
  if (!window.confirm('Delete this comment?')) {
    return;
  }

  try {
    await api(`/api/comments/${commentId}`, { method: 'DELETE' });
    await loadPosts();
  } catch (error) {
    alert(error.message);
  }
}

logoutBtn.addEventListener('click', () => {
  clearToken();
  showAuth();
});

loginTab.addEventListener('click', () => setActiveAuthTab('login'));
registerTab.addEventListener('click', () => setActiveAuthTab('register'));
loginForm.addEventListener('submit', handleLogin);
registerForm.addEventListener('submit', handleRegister);
postForm.addEventListener('submit', handlePostSubmit);
cancelEditBtn.addEventListener('click', resetComposer);

postsContainer.addEventListener('click', async (event) => {
  const button = event.target.closest('button[data-action]');
  if (!button) {
    return;
  }

  const action = button.dataset.action;
  const id = Number(button.dataset.id);

  if (action === 'edit') {
    await handleEditPost(id);
  }

  if (action === 'delete') {
    await handleDeletePost(id);
  }

  if (action === 'delete-comment') {
    await handleDeleteComment(id);
  }
});

postsContainer.addEventListener('submit', async (event) => {
  if (event.target.matches('.comment-form')) {
    await handleCommentSubmit(event);
  }
});

window.addEventListener('load', boot);

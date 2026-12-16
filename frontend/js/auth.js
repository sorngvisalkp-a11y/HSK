
const API_URL = 'http://localhost:5000/api/auth/login';

const loginForm = document.getElementById('loginForm');
const message = document.getElementById('message');
const loginButton = document.getElementById('loginButton');

loginForm.addEventListener('submit', async (event) => {
    event.preventDefault();

    const email = document.getElementById('email').value.trim();
    const password = document.getElementById('password').value;

    message.textContent = 'Signing in...';
    message.style.color = '#123b78';
    loginButton.disabled = true;

    try {
        const response = await fetch(API_URL, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                email,
                password
            })
        });

        const data = await response.json();

        if (!response.ok) {
            throw new Error(data.message || 'Login failed.');
        }

        if (!data.token || !data.user) {
            throw new Error('Login information not received.');
        }

        // Get user role
        const role = data.user.user_role?.toLowerCase();

        // Determine dashboard
        let dashboardURL;

        if (role === 'admin') {
            dashboardURL = 'admin-dashboard.html';
        } else if (role === 'student') {
            dashboardURL = 'dashboard.html';
        } else {
            throw new Error('Invalid user role.');
        }

        // Save authentication data
        localStorage.setItem('hsk_token', data.token);
        localStorage.setItem(
            'hsk_user',
            JSON.stringify(data.user)
        );

        message.textContent = 'Login successful!';
        message.style.color = 'green';

        // Redirect according to role
        window.location.replace(dashboardURL);

    } catch (error) {
        message.textContent = error.message;
        message.style.color = 'red';

    } finally {
        loginButton.disabled = false;
    }
});


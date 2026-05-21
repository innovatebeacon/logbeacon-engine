const fs = require('fs');
const path = require('path');

const filePath = path.join(__dirname, 'dummy_nginx.log');
const stream = fs.createWriteStream(filePath);

const methods = ['GET', 'POST', 'PUT', 'DELETE'];
const statuses = [200, 201, 301, 400, 403, 404, 500, 502, 503];
const paths = ['/', '/api/users', '/login', '/images/logo.png', '/api/data', '/checkout'];

const totalLines = 100000; // Generate 100,000 lines
const startDate = new Date();
startDate.setHours(startDate.getHours() - 2); // Start 2 hours ago

console.log(`Generating ${totalLines} log entries...`);

for (let i = 0; i < totalLines; i++) {
  const method = methods[Math.floor(Math.random() * methods.length)];
  const status = statuses[Math.floor(Math.random() * statuses.length)];
  const route = paths[Math.floor(Math.random() * paths.length)];
  
  // Increment time slightly for each log to simulate a timeline
  const logDate = new Date(startDate.getTime() + (i * 50)); 
  
  // Format: 10/Oct/2000:13:55:36 -0700
  const day = logDate.getDate().toString().padStart(2, '0');
  const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const month = monthNames[logDate.getMonth()];
  const year = logDate.getFullYear();
  const hours = logDate.getHours().toString().padStart(2, '0');
  const mins = logDate.getMinutes().toString().padStart(2, '0');
  const secs = logDate.getSeconds().toString().padStart(2, '0');
  
  const timestamp = `${day}/${month}/${year}:${hours}:${mins}:${secs} +0000`;
  
  const line = `192.168.1.1 - - [${timestamp}] "${method} ${route} HTTP/1.1" ${status} 1024 "-" "TestAgent/1.0"\n`;
  stream.write(line);
}

stream.end();
console.log(`Done! Created ${filePath}`);

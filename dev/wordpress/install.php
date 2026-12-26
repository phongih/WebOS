<?php
/* Step 1: create the tables. A separate process, because WordPress behaves differently while installing. */
$_SERVER['HTTP_HOST'] = '127.0.0.1:8091'; $_SERVER['SERVER_PROTOCOL'] = 'HTTP/1.1'; $_SERVER['REQUEST_METHOD'] = 'GET'; $_SERVER['REQUEST_URI'] = '/';
define( 'WP_INSTALLING', true );
function wp_mail() { return true; } // nothing leaves this machine
require "$argv[1]/wp-load.php"; require_once ABSPATH . 'wp-admin/includes/upgrade.php';
wp_install( 'Trung tâm Mẫu', 'admin', 'admin@example.com', true, '', wp_generate_password( 24 ), 'vi' );
update_option( 'permalink_structure', '/%postname%/' );
update_option( 'template', 'twentytwentyone' ); update_option( 'stylesheet', 'twentytwentyone' );

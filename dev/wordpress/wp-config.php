<?php
// Throwaway development instance: loopback only, no real data, fixed salts on purpose.
define( 'DB_NAME', 'demo' ); define( 'DB_USER', '' ); define( 'DB_PASSWORD', '' ); define( 'DB_HOST', '' );
define( 'DB_CHARSET', 'utf8mb4' ); define( 'DB_COLLATE', '' );
foreach ( [ 'AUTH_KEY','SECURE_AUTH_KEY','LOGGED_IN_KEY','NONCE_KEY','AUTH_SALT','SECURE_AUTH_SALT','LOGGED_IN_SALT','NONCE_SALT' ] as $k ) { define( $k, "dev-only-$k" ); }
define( 'WP_HOME', 'http://127.0.0.1:8091' ); define( 'WP_SITEURL', 'http://127.0.0.1:8091' );
define( 'WP_ENVIRONMENT_TYPE', 'local' ); define( 'WP_HTTP_BLOCK_EXTERNAL', true ); define( 'DISABLE_WP_CRON', true );
define( 'WP_DEBUG', true ); define( 'WP_DEBUG_DISPLAY', PHP_SAPI === 'cli' ); define( 'WP_DISABLE_FATAL_ERROR_HANDLER', true );
$table_prefix = 'wp_';
if ( ! defined( 'ABSPATH' ) ) { define( 'ABSPATH', __DIR__ . '/' ); }
require_once ABSPATH . 'wp-settings.php';

<?php
/* What a small business website typically has besides posts and pages. Synthetic. */
add_action( 'init', function () {
	register_post_type( 'service', [ 'label' => 'Dịch vụ', 'public' => true, 'show_in_rest' => true, 'has_archive' => true, 'supports' => [ 'title', 'editor', 'thumbnail', 'custom-fields' ], 'rewrite' => [ 'slug' => 'dich-vu' ] ] );
	register_post_meta( 'service', 'gia_tu', [ 'show_in_rest' => true, 'single' => true, 'type' => 'string' ] );
	// Not in REST on purpose: the API adapter cannot see it, only the crawler can.
	register_post_type( 'testimonial', [ 'label' => 'Cảm nhận', 'public' => true, 'show_in_rest' => false, 'has_archive' => true, 'rewrite' => [ 'slug' => 'cam-nhan' ] ] );
} );
add_action( 'rest_api_init', fn() => register_rest_route( 'demo-booking/v1', '/slots', [ 'methods' => 'GET', 'callback' => fn() => [], 'permission_callback' => '__return_true' ] ) );
add_action( 'wp_head', function () {
	echo '<script async src="https://www.googletagmanager.com/gtag/js?id=G-DEMO000000"></script>' . "\n";
	if ( is_front_page() ) echo '<meta name="description" content="Trung tâm ngoại ngữ mẫu, dữ liệu giả."><script type="application/ld+json">{"@context":"https://schema.org","@type":"EducationalOrganization","name":"Trung tâm Mẫu"}</script>' . "\n";
} );
add_action( 'template_redirect', function () {
	if ( strtok( $_SERVER['REQUEST_URI'], '?' ) === '/gioi-thieu-cu/' ) { wp_redirect( home_url( '/gioi-thieu/' ), 301 ); exit; }
} );

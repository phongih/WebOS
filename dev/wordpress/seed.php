<?php
/* Step 2: writes synthetic content through its own functions. usage: seed.php <site> <password-file> */
[ , $site, $pwfile ] = $argv;
$_SERVER['HTTP_HOST'] = '127.0.0.1:8091'; $_SERVER['SERVER_PROTOCOL'] = 'HTTP/1.1'; $_SERVER['REQUEST_METHOD'] = 'GET'; $_SERVER['REQUEST_URI'] = '/';
function wp_mail() { return true; }
require "$site/wp-load.php"; require_once ABSPATH . 'wp-admin/includes/image.php';
update_option( 'blogdescription', 'Website mẫu cho WebOS' );
update_option( 'timezone_string', 'Asia/Ho_Chi_Minh' );
foreach ( get_posts( [ 'post_type' => 'any', 'numberposts' => -1, 'post_status' => 'any' ] ) as $p ) wp_delete_post( $p->ID, true );
wp_set_current_user( 1 );
$n = 0;
$add = function ( $type, $title, $content, $extra = [] ) use ( &$n ) {
	$n++;
	$id = wp_insert_post( array_merge( [ 'post_type' => $type, 'post_title' => $title, 'post_content' => $content, 'post_status' => 'publish', 'post_author' => 1, 'post_date' => sprintf( '2026-12-%02d 08:00:00', min( $n, 20 ) ) ], $extra ), true );
	if ( is_wp_error( $id ) ) { fwrite( STDERR, $id->get_error_message() . "\n" ); exit( 1 ); }
	return $id;
};
$image = function ( $name, $alt, $rgb ) {
	$up = wp_upload_dir( '2026/12' ); wp_mkdir_p( $up['path'] ); $f = $up['path'] . "/$name.png";
	$im = imagecreatetruecolor( 1200, 800 ); imagefill( $im, 0, 0, imagecolorallocate( $im, ...$rgb ) ); imagepng( $im, $f );
	$id = wp_insert_attachment( [ 'post_mime_type' => 'image/png', 'post_title' => $name, 'post_status' => 'inherit', 'guid' => $up['url'] . "/$name.png" ], $f );
	wp_update_attachment_metadata( $id, wp_generate_attachment_metadata( $id, $f ) ); update_post_meta( $id, '_wp_attachment_image_alt', $alt );
	return $id;
};
$lop = $image( 'lop-hoc', 'Lớp học đang giờ thảo luận', [ 26, 75, 140 ] );
$le = $image( 'le-tong-ket', 'Lễ tổng kết năm học', [ 200, 120, 40 ] );
$up = wp_upload_dir( '2026/12' ); file_put_contents( $up['path'] . '/hoc-phi-2027.pdf', "%PDF-1.4\n% synthetic\n" );
wp_insert_attachment( [ 'post_mime_type' => 'application/pdf', 'post_title' => 'Học phí 2027', 'post_status' => 'inherit', 'guid' => $up['url'] . '/hoc-phi-2027.pdf' ], $up['path'] . '/hoc-phi-2027.pdf' );
$img = fn( $id ) => '<figure class="wp-block-image"><img src="' . wp_get_attachment_url( $id ) . '" alt="' . esc_attr( get_post_meta( $id, '_wp_attachment_image_alt', true ) ) . '"/></figure>';

$home = $add( 'page', 'Trang chủ', '<p>Chào mừng đến Trung tâm Mẫu. Mọi nội dung ở đây là dữ liệu giả.</p>' . $img( $lop ) . '<p><a href="/gioi-thieu-cu/">Giới thiệu (liên kết cũ)</a></p>', [ 'post_name' => 'trang-chu' ] );
$about = $add( 'page', 'Giới thiệu', '<p>Thành lập năm 2015, ba cơ sở.</p>', [ 'post_name' => 'gioi-thieu' ] );
$team = $add( 'page', 'Đội ngũ', '<p>Giáo viên và nhân viên.</p><p><a href="/khong-ton-tai/">Liên kết hỏng</a></p>', [ 'post_name' => 'doi-ngu', 'post_parent' => $about ] );
$hist = $add( 'page', 'Lịch sử', '<p>Các mốc phát triển.</p>', [ 'post_name' => 'lich-su', 'post_parent' => $about ] );
$form = '<form action="/lien-he/" method="post" aria-label="Đăng ký tư vấn"><p><label>Họ tên <input type="text" name="ho_ten" required></label></p><p><label>Email <input type="email" name="email" required></label></p><p><label>Khoá học <select name="khoa"><option>Giao tiếp</option><option>IELTS</option></select></label></p><p><label>Lời nhắn <textarea name="loi_nhan"></textarea></label></p><p><button type="submit">Gửi</button></p></form>';
remove_all_filters( 'content_save_pre' ); // the seed writes a raw form and an iframe
$contact = $add( 'page', 'Liên hệ', $form . '<p>Bảng học phí: <a href="' . $up['url'] . '/hoc-phi-2027.pdf">tải PDF</a></p><iframe src="https://www.google.com/maps/embed?pb=demo" title="Bản đồ"></iframe>[dat_lich mau="1"]', [ 'post_name' => 'lien-he' ] );
$blog = $add( 'page', 'Tin tức', '', [ 'post_name' => 'tin-tuc' ] );
$add( 'page', 'Bảng giá 2027 (nháp)', '<p>Chưa công bố.</p>', [ 'post_status' => 'draft', 'post_name' => 'bang-gia' ] );
$add( 'page', 'Tài liệu nội bộ', '<p>Nội dung được bảo vệ.</p>', [ 'post_password' => 'demo', 'post_name' => 'noi-bo' ] );
update_option( 'show_on_front', 'page' ); update_option( 'page_on_front', $home ); update_option( 'page_for_posts', $blog );

$cat = fn( $name, $slug, $parent = 0 ) => wp_insert_term( $name, 'category', [ 'slug' => $slug, 'parent' => $parent ] )['term_id'];
$su = $cat( 'Sự kiện', 'su-kien' ); $ht = $cat( 'Hội thảo', 'hoi-thao', $su ); $hoc = $cat( 'Học tập', 'hoc-tap' );
$article = function ( $t, $slug, $cats, $tags, $feat = 0 ) use ( $add ) {
	$id = $add( 'post', $t, "<p>Nội dung mẫu của bài “{$t}”.</p>", [ 'post_name' => $slug, 'post_category' => $cats, 'tags_input' => $tags, 'post_excerpt' => "Tóm tắt: $t" ] );
	if ( $feat ) set_post_thumbnail( $id, $feat );
};
$article( 'Lễ tổng kết năm học 2026', 'le-tong-ket-2026', [ $su ], [ 'học viên' ], $le );
$article( 'Hội thảo phương pháp học từ vựng', 'hoi-thao-tu-vung', [ $ht, $hoc ], [ 'từ vựng', 'phụ huynh' ], $lop );
$article( 'Năm cách luyện nghe mỗi ngày', 'nam-cach-luyen-nghe', [ $hoc ], [ 'luyện nghe' ] );
$s = $add( 'service', 'Luyện thi IELTS', '<p>Lộ trình 6 tháng.</p>', [ 'post_name' => 'luyen-thi-ielts' ] ); update_post_meta( $s, 'gia_tu', '4500000' );
$add( 'service', 'Tiếng Anh giao tiếp', '<p>Lớp buổi tối.</p>', [ 'post_name' => 'giao-tiep' ] );
$add( 'testimonial', 'Cảm nhận của học viên A', '<p>Nội dung giả.</p>', [ 'post_name' => 'hoc-vien-a' ] );

$menu = wp_create_nav_menu( 'Menu chính' );
$item = fn( $title, $args, $parent = 0 ) => wp_update_nav_menu_item( $menu, 0, array_merge( [ 'menu-item-title' => $title, 'menu-item-status' => 'publish', 'menu-item-parent-id' => $parent ], $args ) );
$pg = fn( $id ) => [ 'menu-item-object' => 'page', 'menu-item-object-id' => $id, 'menu-item-type' => 'post_type' ];
$item( 'Trang chủ', $pg( $home ) ); $a = $item( 'Về chúng tôi', $pg( $about ) ); $item( 'Đội ngũ', $pg( $team ), $a ); $item( 'Lịch sử', $pg( $hist ), $a );
$item( 'Dịch vụ', [ 'menu-item-type' => 'custom', 'menu-item-url' => home_url( '/dich-vu/' ) ] ); $item( 'Cảm nhận', [ 'menu-item-type' => 'custom', 'menu-item-url' => home_url( '/cam-nhan/' ) ] );
$item( 'Tin tức', $pg( $blog ) ); $item( 'Liên hệ', $pg( $contact ) ); $item( 'Facebook', [ 'menu-item-type' => 'custom', 'menu-item-url' => 'https://www.facebook.com/example' ] );
set_theme_mod( 'nav_menu_locations', [ 'primary' => $menu ] );
flush_rewrite_rules();
[ $pw ] = WP_Application_Passwords::create_new_application_password( 1, [ 'name' => 'webos-dev' ] );
file_put_contents( $pwfile, "admin:$pw" ); chmod( $pwfile, 0600 );
echo "seeded $n items on WordPress $GLOBALS[wp_version]\n";

<?php
/**
 * Plugin Name: VEA SEO CRM
 * Description: Nhận sửa đổi SEO (tiêu đề, mô tả, canonical, cho phép lập chỉ mục, ảnh chia sẻ) từ dashboard vea-seo và gắn vào Rank Math. Thay đổi 019.
 * Version:     1.0.0
 *
 * Cài đặt: đặt file này vào wp-content/mu-plugins/ (plugin must-use, tự chạy, không cần kích hoạt) và thêm vào wp-config.php, TRƯỚC dòng
 * "That's all, stop editing!":
 *     define( 'VEA_SEO_CRM_URL', 'https://seo-veagroup.vercel.app' );   // địa chỉ dashboard, không có dấu / ở cuối
 *     define( 'VEA_SEO_SITE_KEY', '<khóa riêng của web: npm run seo:site-key bookingkoc.com.vn>' );
 *     // tùy chọn: define( 'VEA_SEO_OG_IMAGE', 'https://.../anh-chia-se-1200x630.jpg' );
 *
 * Nguyên tắc: thiếu cấu hình, dashboard lỗi, hoặc plugin SEO không có thì web chạy y như cũ. Mọi đoạn đều bọc try/catch.
 * Gỡ: đổi tên file thành vea-seo-crm.php.off (hoặc xóa).
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

if ( ! class_exists( 'VEA_SEO_CRM' ) ) {

	final class VEA_SEO_CRM {

		/** Thời gian chờ dashboard (giây). Trang WordPress dựng đồng bộ nên chờ ngắn. */
		const TIMEOUT = 3;
		/** Nhớ kết quả mỗi đường dẫn (giây). Lệnh xóa cache của dashboard xóa sớm hơn khi cần. */
		const CACHE_TTL = 300;
		/** Sau khi dashboard lỗi, nghỉ bao lâu rồi mới hỏi lại (giây). */
		const DOWN_TTL = 30;
		const PATH_RE = '#^/[A-Za-z0-9/._~%-]{0,200}$#';

		/** @var array|null|false null = chưa hỏi, false = không có sửa đổi, array = sửa đổi. */
		private static $override = null;

		public static function init() {
			if ( ! self::configured() ) {
				return;
			}
			add_action( 'send_headers', array( __CLASS__, 'send_marker_header' ) );
			add_action( 'rest_api_init', array( __CLASS__, 'register_routes' ) );
			// Móc của Rank Math (đã đối chiếu mã nguồn Rank Math 1.0.265).
			add_filter( 'rank_math/frontend/title', array( __CLASS__, 'filter_title' ), 99 );
			add_filter( 'rank_math/frontend/description', array( __CLASS__, 'filter_description' ), 99 );
			add_filter( 'rank_math/frontend/canonical', array( __CLASS__, 'filter_canonical' ), 99 );
			add_filter( 'rank_math/frontend/robots', array( __CLASS__, 'filter_robots' ), 99 );
			add_filter( 'rank_math/opengraph/facebook/image', array( __CLASS__, 'filter_og_image' ), 99 );
			add_filter( 'rank_math/opengraph/twitter/image', array( __CLASS__, 'filter_og_image' ), 99 );
		}

		/* ------------------------------------------------------------------ cấu hình */

		private static function configured() {
			return defined( 'VEA_SEO_CRM_URL' ) && defined( 'VEA_SEO_SITE_KEY' )
				&& is_string( VEA_SEO_CRM_URL ) && VEA_SEO_CRM_URL !== ''
				&& is_string( VEA_SEO_SITE_KEY ) && strlen( VEA_SEO_SITE_KEY ) >= 16;
		}

		/** Tên web gửi cho dashboard (khóa riêng tính theo tên này), mặc định là tên miền của site bỏ "www.". */
		private static function site() {
			if ( defined( 'VEA_SEO_SITE' ) && is_string( VEA_SEO_SITE ) && VEA_SEO_SITE !== '' ) {
				return VEA_SEO_SITE;
			}
			$host = wp_parse_url( home_url(), PHP_URL_HOST );
			return is_string( $host ) ? preg_replace( '/^www\./', '', strtolower( $host ) ) : '';
		}

		private static function log( $message ) {
			error_log( '[vea-seo-crm] ' . $message );
		}

		/* ------------------------------------------------------------------ trang hiện tại */

		/** Đường dẫn của trang đang xem (không có tham số), hoặc null nếu không phải trang công khai cần xử lý. */
		private static function current_path() {
			if ( is_admin() || wp_doing_ajax() || wp_doing_cron() || ( defined( 'REST_REQUEST' ) && REST_REQUEST ) ) {
				return null;
			}
			if ( is_feed() || is_robots() || is_search() || is_404() || is_preview() || is_customize_preview() ) {
				return null;
			}
			$uri  = isset( $_SERVER['REQUEST_URI'] ) ? (string) wp_unslash( $_SERVER['REQUEST_URI'] ) : '';
			$path = wp_parse_url( $uri, PHP_URL_PATH );
			if ( ! is_string( $path ) || $path === '' || false !== strpos( $path, '..' ) || ! preg_match( self::PATH_RE, $path ) ) {
				return null;
			}
			return $path;
		}

		/* ------------------------------------------------------------------ hỏi dashboard */

		private static function transient_key( $path ) {
			return 'vea_seo_' . md5( self::site() . '|' . $path );
		}

		/** @return array|false sửa đổi của trang hiện tại, hoặc false nếu không có. */
		private static function override() {
			if ( null !== self::$override ) {
				return self::$override;
			}
			self::$override = false;
			try {
				$path = self::current_path();
				if ( null === $path ) {
					return self::$override;
				}
				$cached = get_transient( self::transient_key( $path ) );
				if ( is_array( $cached ) ) {
					self::$override = $cached ? $cached : false;
					return self::$override;
				}
				if ( get_transient( 'vea_seo_down' ) ) {
					// Dashboard vừa lỗi: không chờ thêm, và không để cache trang giữ bản thiếu sửa đổi.
					self::no_cache( 'dashboard đang lỗi' );
					return self::$override;
				}
				$result = self::fetch( $path );
				if ( null === $result ) {
					set_transient( 'vea_seo_down', 1, self::DOWN_TTL );
					self::no_cache( 'không hỏi được dashboard' );
					return self::$override;
				}
				set_transient( self::transient_key( $path ), $result, self::CACHE_TTL );
				self::$override = $result ? $result : false;
			} catch ( \Throwable $e ) {
				self::log( 'override: ' . $e->getMessage() );
				self::$override = false;
			}
			return self::$override;
		}

		/** Gọi dashboard. Trả mảng (có thể rỗng = không có sửa đổi) hoặc null khi lỗi. */
		private static function fetch( $path ) {
			$url = rtrim( VEA_SEO_CRM_URL, '/' ) . '/api/public/seo?path=' . rawurlencode( $path );
			for ( $try = 1; $try <= 2; $try++ ) {
				$res = wp_remote_get(
					$url,
					array(
						'timeout'     => self::TIMEOUT,
						'redirection' => 0,
						'headers'     => array(
							'x-seo-site' => self::site(),
							'x-seo-key'  => VEA_SEO_SITE_KEY,
						),
					)
				);
				if ( is_wp_error( $res ) ) {
					self::log( $path . ': ' . $res->get_error_code() . ' (lần ' . $try . '/2)' );
					continue;
				}
				$code = (int) wp_remote_retrieve_response_code( $res );
				if ( 200 === $code ) {
					$raw = json_decode( wp_remote_retrieve_body( $res ), true );
					return is_array( $raw ) ? self::clean( $raw ) : null;
				}
				self::log( $path . ': dashboard trả ' . $code . ' (lần ' . $try . '/2)' );
				if ( $code < 500 ) {
					break; // 4xx là cấu hình sai (khóa, tên web), thử lại vô ích.
				}
			}
			return null;
		}

		/** Không tin tuyệt đối dashboard: chỉ nhận đúng các giá trị mở cho Google. */
		private static function clean( array $raw ) {
			$o = array();
			foreach ( array( 'title' => 70, 'description' => 170 ) as $key => $max ) {
				if ( isset( $raw[ $key ] ) && is_string( $raw[ $key ] ) ) {
					$v   = trim( $raw[ $key ] );
					$len = function_exists( 'mb_strlen' ) ? mb_strlen( $v, 'UTF-8' ) : strlen( $v );
					if ( '' !== $v && $len <= $max && ! preg_match( '/[<>]/', $v ) ) {
						$o[ $key ] = $v;
					}
				}
			}
			if ( isset( $raw['canonical'] ) && 'self' === $raw['canonical'] ) {
				$o['canonical'] = 'self';
			}
			if ( isset( $raw['robots'] ) && 'index' === $raw['robots'] ) {
				$o['robots'] = 'index';
			}
			if ( isset( $raw['share'] ) && 'auto' === $raw['share'] ) {
				$o['share'] = 'auto';
			}
			return $o;
		}

		/** Đánh dấu trang không được LiteSpeed cache (khi không hỏi được dashboard), để lượt xem sau hỏi lại. */
		private static function no_cache( $reason ) {
			if ( ! headers_sent() ) {
				do_action( 'litespeed_control_set_nocache', 'vea-seo-crm: ' . $reason );
			}
		}

		/* ------------------------------------------------------------------ áp dụng vào Rank Math */

		public static function filter_title( $title ) {
			try {
				$o = self::override();
				return ( $o && isset( $o['title'] ) ) ? $o['title'] : $title;
			} catch ( \Throwable $e ) {
				return $title;
			}
		}

		public static function filter_description( $description ) {
			try {
				$o = self::override();
				return ( $o && isset( $o['description'] ) ) ? $o['description'] : $description;
			} catch ( \Throwable $e ) {
				return $description;
			}
		}

		public static function filter_canonical( $canonical ) {
			try {
				$o = self::override();
				if ( $o && isset( $o['canonical'] ) ) {
					$path = self::current_path();
					if ( null !== $path ) {
						return home_url( $path );
					}
				}
			} catch ( \Throwable $e ) {
				self::log( 'canonical: ' . $e->getMessage() );
			}
			return $canonical;
		}

		/** Chỉ mở: bỏ noindex và nosnippet, không bao giờ thêm chặn. */
		public static function filter_robots( $robots ) {
			try {
				$o = self::override();
				if ( $o && isset( $o['robots'] ) && is_array( $robots ) ) {
					foreach ( $robots as $key => $value ) {
						if ( 'noindex' === $value ) {
							$robots[ $key ] = 'index';
						}
						if ( 'nosnippet' === $value || 'nosnippet' === $key ) {
							unset( $robots[ $key ] );
						}
					}
				}
			} catch ( \Throwable $e ) {
				self::log( 'robots: ' . $e->getMessage() );
			}
			return $robots;
		}

		/** Thẻ chia sẻ "auto": trang chưa có ảnh thì dùng ảnh dự phòng (Rank Math gọi bộ lọc này cả khi chưa có ảnh). */
		public static function filter_og_image( $image ) {
			try {
				$o = self::override();
				if ( $o && isset( $o['share'] ) && empty( $image ) ) {
					$fallback = self::fallback_image();
					if ( '' !== $fallback ) {
						return $fallback;
					}
				}
			} catch ( \Throwable $e ) {
				self::log( 'og:image: ' . $e->getMessage() );
			}
			return $image;
		}

		private static function fallback_image() {
			if ( defined( 'VEA_SEO_OG_IMAGE' ) && is_string( VEA_SEO_OG_IMAGE ) && '' !== VEA_SEO_OG_IMAGE ) {
				return VEA_SEO_OG_IMAGE;
			}
			$logo = (int) get_theme_mod( 'custom_logo' );
			if ( $logo > 0 ) {
				$url = wp_get_attachment_image_url( $logo, 'full' );
				if ( is_string( $url ) && '' !== $url ) {
					return $url;
				}
			}
			$icon = get_site_icon_url( 512 );
			return is_string( $icon ) ? $icon : '';
		}

		/* ------------------------------------------------------------------ nhận diện đã cài */

		public static function send_marker_header() {
			if ( ! is_admin() && ! headers_sent() ) {
				header( 'x-seo-crm: 1' );
			}
		}

		/* ------------------------------------------------------------------ lệnh từ dashboard */

		public static function register_routes() {
			register_rest_route(
				'vea-seo/v1',
				'/purge',
				array(
					'methods'             => 'POST',
					'callback'            => array( __CLASS__, 'handle_purge' ),
					'permission_callback' => '__return_true', // tự kiểm khóa riêng trong handle_purge
				)
			);
		}

		/** POST /wp-json/vea-seo/v1/purge  {path}  (header x-seo-key). Xóa bộ nhớ tạm và cache LiteSpeed của đúng trang đó. */
		public static function handle_purge( $request ) {
			// Cache REST API của LiteSpeed đang bật: lệnh này không bao giờ được cache.
			do_action( 'litespeed_control_set_nocache', 'vea-seo-crm purge' );
			nocache_headers();
			try {
				$given = (string) $request->get_header( 'x-seo-key' );
				if ( '' === $given || ! hash_equals( (string) VEA_SEO_SITE_KEY, $given ) ) {
					return new \WP_REST_Response( array( 'error' => 'Unauthorized' ), 401 );
				}
				$body = $request->get_json_params();
				$path = is_array( $body ) && isset( $body['path'] ) && is_string( $body['path'] ) ? $body['path'] : '';
				if ( '' === $path || false !== strpos( $path, '..' ) || ! preg_match( self::PATH_RE, $path ) ) {
					return new \WP_REST_Response( array( 'error' => 'path không hợp lệ' ), 400 );
				}
				delete_transient( self::transient_key( $path ) );
				delete_transient( 'vea_seo_down' );
				$urls = array_unique( array( home_url( $path ), home_url( untrailingslashit( $path ) ), home_url( trailingslashit( $path ) ) ) );
				foreach ( $urls as $url ) {
					do_action( 'litespeed_purge_url', $url );
				}
				return new \WP_REST_Response( array( 'ok' => true ), 200 );
			} catch ( \Throwable $e ) {
				self::log( 'purge: ' . $e->getMessage() );
				return new \WP_REST_Response( array( 'error' => 'lỗi' ), 500 );
			}
		}
	}

	VEA_SEO_CRM::init();
}

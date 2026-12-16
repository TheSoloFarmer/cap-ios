import AVKit
import UIKit

/// Phase-1 player: AVPlayer only, no libVLC/VLCKit fallback yet (see README.md). Covers the
/// formats AVFoundation already understands natively (H.264/HEVC/AAC MP4, HLS) - RedGifs/Tube
/// output and most web video already match that. Exotic torrent-download codecs are the gap;
/// that's the VLCKit integration flagged as not-yet-done.
enum NativePlayer {
    static func present(url: String, label: String) {
        guard let u = URL(string: url), let root = UIApplication.shared.connectedScenes
            .compactMap({ ($0 as? UIWindowScene)?.keyWindow })
            .first?.rootViewController else { return }
        let vc = AVPlayerViewController()
        vc.player = AVPlayer(url: u)
        var top = root
        while let presented = top.presentedViewController { top = presented }
        top.present(vc, animated: true) { vc.player?.play() }
    }
}

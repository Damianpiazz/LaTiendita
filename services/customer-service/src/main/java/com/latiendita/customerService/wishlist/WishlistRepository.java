package com.latiendita.customerService.wishlist;

import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

public interface WishlistRepository extends JpaRepository<WishlistItemEntity, UUID> {

    List<WishlistItemEntity> findByCustomerSubOrderByCreatedAtDescProductIdDesc(String customerSub);

    Optional<WishlistItemEntity> findByCustomerSubAndProductId(String customerSub, Long productId);

    long deleteByCustomerSubAndProductId(String customerSub, Long productId);
}
